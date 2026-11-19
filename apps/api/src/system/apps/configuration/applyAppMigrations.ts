import type { IAppMigration } from 'herp-types';
import { createHash } from 'node:crypto';
import Semver from 'semver';
import MigrationService from '../../migrations/MigrationService.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import AdministrationError from '../../systemLogMessages/AdministrationError.js';
import AppError from '../AppError.js';
import { configNameParamsOf, configNameProblems } from '../../configTypes/configNames.js';
import { consoleError, consoleLog, consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The migrations an app ships: which of them an install or update runs (selectMigrations),
 * the identity each is tracked under (appMigrationKey), the validation that refuses a set before the
 * first write of the installation (validateAppMigrations: actions outside the app contract or of no
 * adapter, the system bundle, a workflow runAs, a value that is no config name, targets nothing
 * knows), and applying them (applyAppMigrations).
 */

/**
 * Which of an app's migrations to apply.
 *
 * An app ships its whole update path, so the core picks the stretch between what is installed
 * and what is being installed. `from` omitted marks a **fresh installation**, and then nothing runs:
 * the shipped configuration already is the target state, and replaying the history that led to it
 * would at best be redundant and at worst destructive — a `renameField` has nothing to rename.
 */
export interface IMigrationRange {
    /** Currently installed app version. Omitted on a fresh installation. */
    from?: string;
    /** Version being installed. */
    to: string;
}

/**
 * Order by version, keeping the incoming order within one version.
 *
 * The SDK hands migrations over in filename order, which is how an app author sequences several
 * migrations of the same version. Array.prototype.sort is stable, so comparing only the versions
 * preserves that.
 */
function byVersion(a: IAppMigration, b: IAppMigration): number {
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
    migrations: Array<IAppMigration>,
    range: IMigrationRange,
): Array<IAppMigration> {
    // A fresh installation gets the state, never the history that produced it.
    if (!range.from) {
        return [];
    }

    // An app is free to carry any version string — an externally hosted one might report "v1".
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
 * The operations an app is allowed to ship in a migration.
 *
 * Everything `ensure*` (idempotent config writes), plus the structural data operations an update
 * path legitimately needs — each of which names the entity and bundle it touches, so an operator
 * can read what it does. What is *not* here is deliberate: `script` and `databaseScript` execute
 * arbitrary pipelines or modules against any collection, which no review can make legible — a
 * app that needs one is asking for the core's keys.
 */
const ALLOWED_DATA_ACTIONS = new Set([
    'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'renameEntity', 'removeEntity',
    // The one way an entry leaves a list a delivery only adds to (a placement, an action, a column,
    // an enum item) — an app ships it when it stops delivering the entry.
    'removeConfigurationListEntry',
]);

function isAllowedServiceAction(action: string): boolean {
    return /^ensure[A-Z]/.test(action) || ALLOWED_DATA_ACTIONS.has(action);
}

/**
 * The stable identity a shipped migration is tracked under.
 *
 * The files the core writes get fresh `_mid`s per run, so they cannot say "this already happened".
 * This key can: app, version, and a fingerprint of the migration's content — so a retried
 * update skips exactly the migrations that already ran, and an author who edits one between
 * attempts gets the edited one executed. The label is part of the content on purpose: two
 * migrations of one version may legitimately carry identical operations, and without it the second
 * would be mistaken for the first.
 */
export function appMigrationKey(appName: string, migration: IAppMigration): string {
    const fingerprint = createHash('sha256')
        .update(JSON.stringify({ label: migration.label, operations: migration.operations }))
        .digest('hex')
        .slice(0, 12);
    return `AppMigration.${appName}.${migration.version}.${fingerprint}`;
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
 * the reason — and again defensively by {@link applyAppMigrations}. Five classes of refusal:
 * an action outside the app contract (see {@link isAllowedServiceAction}); an action no
 * registered adapter supports at all — a typo that would otherwise be reported "done" without
 * anything having happened; an operation carrying a workflow's `runAs`, which only the operator
 * picks; a migration bundle or an operation param that names a config file by something that is no
 * config name (configNames), which the write would refuse only after the installation's earlier
 * writes; and, when the delivered configurations are handed in, an operation whose target entity
 * or field exists neither today nor in the delivery. That last check is what
 * keeps the migrations-before-configuration order honest: a migration referencing state that
 * nothing ships would wedge the update at apply time, in a retry loop far harder to read than a
 * validation message — and a typo'd setDefault target would otherwise write a bogus field onto
 * every document while the config side silently skips.
 */
export async function validateAppMigrations(
    migrations: Array<IAppMigration> | undefined,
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
        // app delivery has business there. Shared bundles like masterdata stay open. There is no
        // full ownership model per bundle yet, but the rule for the system bundle is already clear.
        if (String(migration.bundle) === 'system') {
            problems.push(`${migration.label} (${migration.version}): an app migration may not target the system bundle`);
        }
        for (const problem of configNameProblems({ bundle: migration.bundle }, ['bundle'])) {
            problems.push(`${migration.label} (${migration.version}): ${problem}`);
        }

        for (const operation of migration.operations) {
            const params = operation.params as Record<string, unknown>;

            if (!isAllowedServiceAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" is not an operation an app may ship`);
                continue;
            }
            if (!executor.supportsAction(operation.action)) {
                problems.push(`${migration.label} (${migration.version}): no adapter implements "${operation.action}" — most likely a typo`);
                continue;
            }
            if (String(params?.bundle ?? '') === 'system') {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" targets the system bundle, which no app may touch`);
                continue;
            }
            // A workflow's runAs, refused as in validateAppConfigurations: a migration is only another
            // road to the same yml key (ensureWorkflow writes it, setting and clearing alike).
            if (params?.runAs !== undefined) {
                problems.push(`${migration.label} (${migration.version}): "${operation.action}" carries runAs, which no app may ship — the operator alone picks the user a workflow runs as`);
                continue;
            }
            const nameProblems = configNameProblems(params ?? {}, configNameParamsOf(operation.action));
            if (nameProblems.length) {
                problems.push(...nameProblems.map((problem) => `${migration.label} (${migration.version}): "${operation.action}" ${problem}`));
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
        throw new AppError('badData', `The shipped migrations cannot be applied: ${problems.join(' | ')}`);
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
            if (configuration.name) { entities.add(String(configuration.name)); }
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
        const { default: ConfigurationService } = await import('../../configurations/ConfigurationService.js');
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
 * Apply the migrations an app ships, for the version range being installed.
 *
 * Each is applied through {@link MigrationService.createAndApplyMigration}, which assigns the
 * sequence + `_mid` and writes it into `configurations/<bundle>/migrations/` — unlike the shipped
 * configuration, a migration is worth recording: it is the only trace of a change that the config
 * files cannot express. A config-only one (all `ensure*`) is written only when the operator turned
 * on `configurationManagement.writeEnsureMigrations`; the identity marked below covers it either way. The app is trusted for its own `source` name only; sequencing stays
 * collision-free because the core assigns it.
 *
 * Every selected migration is attempted, and then a single aggregate error names every failure —
 * mirroring {@link applyAppConfigurations}. Throwing is what keeps the version honest: the
 * caller must not advance `installedVersion` past a migration that did not run, because the next
 * update's range would start above it and the change would be skipped forever.
 *
 * Sequential (not parallel) is mandatory: `_getNextSequence` reads disk + tracker between
 * iterations, so concurrent applies would compute duplicate sequence numbers.
 */
export async function applyAppMigrations(
    appName: string,
    migrations: Array<IAppMigration> | undefined,
    range: IMigrationRange,
    onOperation?: MigrationProgress,
): Promise<void> {
    if (!migrations?.length) {
        return;
    }

    await validateAppMigrations(migrations);

    const invalid = migrations.filter((migration) => !Semver.valid(migration.version));
    if (invalid.length) {
        // Not fatal: the remaining migrations are still applicable, and refusing the whole update
        // over one malformed version string would be worse than skipping it loudly.
        consoleWarn(
            `Skipping ${invalid.length} migration(s) of "${appName}" with an unusable version: `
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
        const identity = appMigrationKey(appName, migration);
        if (await tracker.isApplied(identity)) {
            consoleLog(`Skipping "${migration.label}" (${migration.version}) — already applied by an earlier attempt`);
            continue;
        }

        try {
            await MigrationService.getInstance().createAndApplyMigration(
                migration.bundle,
                appName,
                migration.label,
                migration.operations,
                onOperation,
                // Unlike a designer, an app has no registry of its own to update — it writes
                // files and nothing else. Per migration rather than once at the end, because the
                // next migration may build on what this one created, and some operations resolve
                // what they need through the registries.
                { reloadConfiguration: true },
            );
            await tracker.markApplied({
                _mid: identity,
                source: appName,
                sequence: 0,
                bundle: migration.bundle,
                label: migration.label,
                operations: migration.operations,
            });
        } catch (e) {
            const message = errorMessage(e);
            consoleError('App migration failed', message);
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
            message: `Shipped migration of "${appName}" failed: ${failures.join(' | ')}. `
                + `${notAttempted > 0 ? `${notAttempted} later migration(s) were not attempted — the history stays in order. ` : ''}`
                + `The installed version was not advanced, so the update stays pending and can be retried.`,
            readableOnUi: true,
            variant: 'error',
            source: 'applyAppMigrations',
        });
    }
}
