import type { IServiceMigration } from 'herp-types';
import { createHash } from 'node:crypto';
import Semver from 'semver';
import MigrationService from '../migrations/MigrationService.js';
import type { MigrationProgress } from '../migrations/MigrationExecutor.js';
import AdministrationError from '../systemLogMessages/AdministrationError.js';
import ServiceError from './ServiceError.js';
import { consoleError, consoleLog, consoleWarn } from '../utils/helper.js';

/**
 * Which of a service's migrations to apply.
 *
 * A service ships its whole update path, so the core picks the stretch between what is installed
 * and what is being installed. `from` omitted marks a **fresh installation**, and then nothing runs:
 * the shipped configuration already is the target state, and replaying the history that led to it
 * would at best be redundant and at worst destructive — a `renameField` has nothing to rename.
 */
export interface IMigrationRange {
    /** Currently installed service version. Omitted on a fresh installation. */
    from?: string;
    /** Version being installed. */
    to: string;
}

/**
 * Order by version, keeping the incoming order within one version.
 *
 * The SDK hands migrations over in filename order, which is how a service author sequences several
 * migrations of the same version. Array.prototype.sort is stable, so comparing only the versions
 * preserves that.
 */
function byVersion(a: IServiceMigration, b: IServiceMigration): number {
    return Semver.compare(a.version, b.version);
}

/**
 * Select the migrations that lie between the installed and the target version.
 *
 * Exported for the tests: this is the whole correctness of the update path in one function, and the
 * interesting cases (fresh install, multi-version jump, downgrade, equal versions) are far easier to
 * pin down here than through an installation.
 */
export function selectMigrations(
    migrations: Array<IServiceMigration>,
    range: IMigrationRange,
): Array<IServiceMigration> {
    // A fresh installation gets the state, never the history that produced it.
    if (!range.from) {
        return [];
    }

    // A service is free to carry any version string — an externally hosted one might report "v1".
    // Without two comparable versions there is no range, and guessing one would risk running a
    // mutative migration that was never meant for this instance.
    if (!Semver.valid(range.from) || !Semver.valid(range.to)) {
        return [];
    }

    // A downgrade cannot be expressed by migrations — they only ever run forwards. Selecting
    // nothing is the honest answer; the caller decides whether to refuse the whole operation.
    if (Semver.lt(range.to, range.from)) {
        return [];
    }

    return migrations
        .filter((migration) => Semver.gt(migration.version, range.from) && Semver.lte(migration.version, range.to))
        .sort(byVersion);
}

/**
 * The operations a service is allowed to ship in a migration.
 *
 * Everything `ensure*` (idempotent config writes), plus the structural data operations an update
 * path legitimately needs — each of which names the entity and bundle it touches, so an operator
 * can read what it does. What is *not* here is deliberate: `script` and `databaseScript` execute
 * arbitrary pipelines or modules against any collection, which no review can make legible — a
 * service that needs one is asking for the core's keys.
 */
const ALLOWED_DATA_ACTIONS = new Set([
    'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'renameEntity', 'removeEntity',
]);

function isAllowedServiceAction(action: string): boolean {
    return /^ensure[A-Z]/.test(action) || ALLOWED_DATA_ACTIONS.has(action);
}

/**
 * The stable identity a shipped migration is tracked under.
 *
 * The files the core writes get fresh `_mid`s per run, so they cannot say "this already happened".
 * This key can: service, version, and a fingerprint of the migration's content — so a retried
 * update skips exactly the migrations that already ran, and an author who edits one between
 * attempts gets the edited one executed. The label is part of the content on purpose: two
 * migrations of one version may legitimately carry identical operations, and without it the second
 * would be mistaken for the first.
 */
export function serviceMigrationKey(serviceName: string, migration: IServiceMigration): string {
    const fingerprint = createHash('sha256')
        .update(JSON.stringify({ label: migration.label, operations: migration.operations }))
        .digest('hex')
        .slice(0, 12);
    return `ServiceMigration.${serviceName}.${migration.version}.${fingerprint}`;
}

/** The shape of a delivered config object as far as target validation cares. */
interface IDeliveredConfiguration {
    type: string;
    name?: string;
    fields?: Record<string, unknown>;
    [key: string]: unknown;
}

/**
 * Refuse a shipped migration set the core would not, or must not, run.
 *
 * Called from the install/update validation step — before the first write, where the operator sees
 * the reason — and again defensively by {@link applyServiceMigrations}. Three classes of refusal:
 * an action outside the service contract (see {@link isAllowedServiceAction}); an action no
 * registered adapter supports at all — a typo that would otherwise be reported "done" without
 * anything having happened; and, when the delivered configurations are handed in, an operation
 * whose target entity or field exists neither today nor in the delivery. That last check is what
 * keeps the migrations-before-configuration order honest: a migration referencing state that
 * nothing ships would wedge the update at apply time, in a retry loop far harder to read than a
 * validation message — and a typo'd setDefault target would otherwise write a bogus field onto
 * every document while the config side silently skips.
 */
export async function validateServiceMigrations(
    migrations: Array<IServiceMigration> | undefined,
    delivered?: Array<IDeliveredConfiguration>,
): Promise<void> {
    if (!migrations?.length) {
        return;
    }

    const executor = MigrationService.getInstance().executor;
    const problems: Array<string> = [];
    const targets = delivered ? await knownMigrationTargets(delivered) : undefined;

    for (const migration of migrations) {
        // The system bundle is the core's own configuration and data (users, api keys, meta). No
        // service delivery has business there — shared bundles like masterdata stay open, a full
        // ownership model per bundle is a later step, but this line is unambiguous today.
        if (String(migration.bundle) === 'system') {
            problems.push(`${migration.label} (${migration.version}): a service migration may not target the system bundle`);
        }

        for (const operation of migration.operations) {
            const params = operation.params as Record<string, unknown>;

            if (!isAllowedServiceAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" is not an operation a service may ship`);
                continue;
            }
            if (!executor.supportsAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): no adapter implements "${operation.action}" — most likely a typo`);
                continue;
            }
            if (String(params?.bundle ?? '') === 'system') {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" targets the system bundle, which no service may touch`);
                continue;
            }

            if (!targets) {
                continue;
            }

            // Target sanity, against what exists plus what this very delivery ships. Entity names
            // only — bundles are not resolved here — so this is a typo gate, not an ownership one.
            const entity = String(params?.entity ?? '');
            if (entity && !targets.entities.has(entity)) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" targets entity "${entity}", which neither exists nor is delivered`);
                continue;
            }

            // The one operation whose data half writes a key onto every document: a typo'd field
            // name must not pass just because the config half now tolerates it.
            if (operation.action === 'setDefault') {
                const field = String(params?.name ?? '');
                if (field && !targets.fields.has(field)) {
                    problems.push(`${migration.label} (${migration.version}): setDefault targets field "${field}", which neither exists nor is delivered`);
                }
            }
        }
    }

    if (problems.length) {
        throw new ServiceError('badData', `The shipped migrations cannot be applied: ${problems.join(' | ')}`);
    }
}

/** Every entity and field name an operation may legitimately reference: current state ∪ delivery. */
async function knownMigrationTargets(
    delivered: Array<IDeliveredConfiguration>,
): Promise<{ entities: Set<string>; fields: Set<string> }> {
    const entities = new Set<string>();
    const fields = new Set<string>();

    const collect = (configuration: IDeliveredConfiguration): void => {
        if (configuration.type === 'entity') {
            if (configuration.name) entities.add(String(configuration.name));
            for (const key of Object.keys(configuration.fields ?? {})) {
                fields.add(key);
            }
        }
        if (configuration.type === 'field' && configuration.name) {
            fields.add(String(configuration.name));
        }
    };

    for (const configuration of delivered) {
        collect(configuration);
    }

    // Best-effort: without the registries (early boot, isolated tests) the delivery alone decides.
    try {
        const { default: ConfigurationService } = await import('../configurations/ConfigurationService.js');
        const existing = await ConfigurationService.getInstance().getConfigurationsByType('entity');
        for (const configuration of existing) {
            collect(configuration as IDeliveredConfiguration);
        }
    } catch {
        // The check then only knows what is delivered — stricter, never looser.
    }

    return { entities, fields };
}

/**
 * Apply the migrations a service ships, for the version range being installed.
 *
 * Each is applied through {@link MigrationService.createAndApplyMigration}, which assigns the
 * sequence + `_mid` and writes it into `configurations/<bundle>/migrations/` — unlike the shipped
 * configuration, a migration is worth recording: it is the only trace of a change that the config
 * files cannot express. The service is trusted for its own `source` name only; sequencing stays
 * collision-free because the core assigns it.
 *
 * Every selected migration is attempted, and then a single aggregate error names every failure —
 * mirroring {@link applyServiceConfigurations}. Throwing is what keeps the version honest: the
 * caller must not advance `installedVersion` past a migration that did not run, because the next
 * update's range would start above it and the change would be skipped forever.
 *
 * Sequential (not parallel) is mandatory: `_getNextSequence` reads disk + tracker between
 * iterations, so concurrent applies would compute duplicate sequence numbers.
 */
export async function applyServiceMigrations(
    serviceName: string,
    migrations: Array<IServiceMigration> | undefined,
    range: IMigrationRange,
    onOperation?: MigrationProgress,
): Promise<void> {
    if (!migrations?.length) {
        return;
    }

    await validateServiceMigrations(migrations);

    const invalid = migrations.filter((migration) => !Semver.valid(migration.version));
    if (invalid.length) {
        // Not fatal: the remaining migrations are still applicable, and refusing the whole update
        // over one malformed version string would be worse than skipping it loudly.
        consoleWarn(
            `Skipping ${invalid.length} migration(s) of "${serviceName}" with an unusable version: `
            + invalid.map((migration) => `${migration.label} (${migration.version})`).join(', '),
        );
    }

    const selected = selectMigrations(migrations.filter((migration) => Semver.valid(migration.version)), range);
    const failures: Array<string> = [];
    const tracker = MigrationService.getInstance().tracker;
    let notAttempted = 0;

    for (const [position, migration] of selected.entries()) {
        // A retried update selects the same range — installedVersion only advances on total
        // success — so each shipped migration carries a stable identity and is marked once it ran.
        // Content-addressed rather than positional: an author editing a migration between attempts
        // gets the edited one executed, an untouched one is never executed twice.
        const identity = serviceMigrationKey(serviceName, migration);
        if (await tracker.isApplied(identity)) {
            consoleLog(`Skipping "${migration.label}" (${migration.version}) — already applied by an earlier attempt`);
            continue;
        }

        try {
            await MigrationService.getInstance().createAndApplyMigration(
                migration.bundle,
                serviceName,
                migration.label,
                migration.operations,
                onOperation,
                // Unlike a designer, a service has no registry of its own to update — it writes
                // files and nothing else. Per migration rather than once at the end, because the
                // next migration may build on what this one created, and some operations resolve
                // what they need through the registries.
                { reloadConfiguration: true },
            );
            await tracker.markApplied({
                _mid: identity,
                source: serviceName,
                sequence: 0,
                bundle: migration.bundle,
                label: migration.label,
                operations: migration.operations,
            });
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            consoleError('Service migration failed', message);
            failures.push(`${migration.label} (${migration.version}): ${message}`);
            // Migrations are an ordered history: a successor builds on this one and must stay
            // unexecuted — and unmarked — until it has run, so the retry replays the tail in
            // order. Continuing here would mark later migrations applied while an earlier one is
            // missing, and no retry could ever put that sequence back together.
            notAttempted = selected.length - position - 1;
            break;
        }
    }

    if (failures.length) {
        throw new AdministrationError({
            message: `Shipped migration of "${serviceName}" failed: ${failures.join(' | ')}. `
                + `${notAttempted > 0 ? `${notAttempted} later migration(s) were not attempted — the history stays in order. ` : ''}`
                + `The installed version was not advanced, so the update stays pending and can be retried.`,
            readableOnUi: true,
            variant: 'error',
            source: 'applyServiceMigrations',
        });
    }
}
