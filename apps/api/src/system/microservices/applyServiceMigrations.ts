import type { IServiceMigration } from 'herp-types';
import Semver from 'semver';
import MigrationService from '../migrations/MigrationService.js';
import type { MigrationProgress } from '../migrations/MigrationExecutor.js';
import { consoleError, consoleWarn } from '../utils/helper.js';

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
 * Apply the migrations a service ships, for the version range being installed.
 *
 * Each is applied through {@link MigrationService.createAndApplyMigration}, which assigns the
 * sequence + `_mid` and writes it into `configurations/<bundle>/migrations/` — unlike the shipped
 * configuration, a migration is worth recording: it is the only trace of a change that the config
 * files cannot express. The service is trusted for its own `source` name only; sequencing stays
 * collision-free because the core assigns it.
 *
 * Best-effort by design, mirroring the configuration step: a failing migration is logged and
 * recorded as `failed`, and the run continues.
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

    for (const migration of selected) {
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
        } catch (e) {
            consoleError('Service migration failed', e instanceof Error ? e.message : String(e));
        }
    }
}
