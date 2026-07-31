import type { IServiceMigration } from 'herp-types';
import MigrationService from '../migrations/MigrationService.js';
import type { MigrationProgress } from '../migrations/MigrationExecutor.js';
import { consoleError } from '../utils/helper.js';

/**
 * Apply the ensure migrations a service ships in its install manifest.
 *
 * Each migration is applied sequentially through {@link MigrationService.createAndApplyMigration},
 * which assigns the sequence + `_mid`, writes the migration into the versioned
 * `configurations/<bundle>/migrations/` folder, merges its `ensure*` operations into any existing
 * config (preserving admin edits), tracks it (applied/failed), and is idempotent (a re-apply that
 * changes nothing is a no-op). The service is trusted for its own `source` name only; sequencing
 * stays collision-free because the core — not the service — assigns the sequence.
 *
 * Best-effort by design, mirroring the install config loop: a failing migration is logged and
 * recorded as `failed` in the tracker, and installation continues (the service is already flagged
 * installed and must still receive its credentials).
 *
 * Sequential (not parallel) is mandatory: `_getNextSequence` reads disk + tracker between
 * iterations, so concurrent applies would compute duplicate sequence numbers.
 */
export async function applyServiceMigrations(
    serviceName: string,
    migrations?: Array<IServiceMigration>,
    onOperation?: MigrationProgress,
): Promise<void> {
    if (!migrations) {
        return;
    }

    for (const migration of migrations) {
        try {
            await MigrationService.getInstance().createAndApplyMigration(
                migration.bundle,
                serviceName,
                migration.label,
                migration.operations,
                onOperation,
            );
        } catch (e) {
            consoleError('Service migration failed', e instanceof Error ? e.message : String(e));
        }
    }
}
