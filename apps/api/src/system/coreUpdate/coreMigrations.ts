import * as Fs from 'node:fs';
import * as Path from 'node:path';
import type { IMigration, IServiceMigration } from 'herp-types';
import type { IServiceFile } from 'herp-types/service';
import { parseMigrations } from 'herp-types/service';
import MigrationService from '../migrations/MigrationService.js';
import { selectMigrations, serviceMigrationKey } from '../microservices/applyServiceMigrations.js';
import CoreIdentityService from './CoreIdentityService.js';
import { CORE_APP_ROOTS } from './coreBoot.js';
import { consoleLog } from '../utils/helper.js';

/**
 * @file The core's shipped, versioned migrations — the image's `migrations/` folder.
 *
 * The same file contract a service ships (`NNNN__slug.migration.yml`, each carrying `bundle`,
 * `version`, `label`, `operations`), applied by a different hand: a service's migrations are
 * applied by the OLD core reading them out of the image, the core's own are applied by the NEW
 * code itself — at candidate boot on the reviewed road, at first boot on the compose road. That
 * is why there is no allow-list here: these run as trusted first-party code from the image the
 * operator chose, and `databaseScript` modules resolve against the shipped folder the way every
 * migration's `_sourcePath` does.
 *
 * Selection is the services' rule exactly: `(previous stamp, own version]`, fresh install runs
 * nothing (the shipped state already IS the target), tracked per migration under the same
 * content-addressed keys — so a retried or interrupted update resumes instead of re-running.
 */

const MIGRATIONS_DIRECTORY = 'migrations';

type ShippedMigration = IServiceMigration & { sourcePath: string };

/** The migration files of the first app root that ships a `migrations/` folder. */
function readShippedMigrations(appRoots: Array<string>): Array<ShippedMigration> {
    const root = appRoots.map((entry) => Path.join(entry, MIGRATIONS_DIRECTORY)).find((dir) => Fs.existsSync(dir));
    if (!root) {
        return [];
    }

    const names = Fs.readdirSync(root).filter((name) => /\.migration\.ya?ml$/.test(name)).sort();
    const migrations: Array<ShippedMigration> = [];
    for (const name of names) {
        const sourcePath = Path.join(root, name);
        const file: IServiceFile = { name, content: Fs.readFileSync(sourcePath, 'utf8') };
        // One file at a time so each parsed migration keeps its path — a broken file throws and
        // fails the boot loudly, which on the candidate becomes the reported error.
        const [parsed] = parseMigrations([file]);
        if (parsed) {
            migrations.push({ ...parsed, sourcePath });
        }
    }
    return migrations;
}

/**
 * Apply the shipped core migrations that lie between the previous stamp and the running version.
 *
 * Runs after {@link MigrationService.init} (tracker + adapters ready, customer-tree migrations
 * done) and BEFORE {@link CoreIdentityService.stampVersion} — the stamp is the range's lower
 * bound, and writing it first would collapse the range on the one boot that has work to do.
 *
 * @returns how many migrations were applied
 */
export async function applyCoreMigrations(options?: { appRoots?: Array<string> }): Promise<number> {
    const version = CoreIdentityService.getInstance().version;
    if (!version) {
        return 0;
    }

    const shipped = readShippedMigrations(options?.appRoots ?? CORE_APP_ROOTS);
    if (!shipped.length) {
        return 0;
    }

    const tracker = MigrationService.getInstance().tracker;
    const from = (await tracker.getVersionManifest())?.herp;
    // selectMigrations filters and sorts the given objects — identity is preserved, so the
    // sourcePath each entry carries survives the selection.
    const selected = selectMigrations(shipped, { from, to: version }) as Array<ShippedMigration>;

    let applied = 0;
    for (const migration of selected) {
        const key = serviceMigrationKey('herp', migration);
        if (await tracker.isApplied(key)) {
            continue;
        }

        const runnable: IMigration = {
            _mid: key,
            source: 'herp-core',
            sequence: 0,
            bundle: migration.bundle,
            label: migration.label,
            operations: migration.operations,
            _sourcePath: migration.sourcePath,
        };
        consoleLog(`Core migration ${migration.version}: ${migration.label}`);
        // The executor tracks applied/failed under the _mid and throws on failure — a boot that
        // cannot bring its history in effect must not come up as if it had.
        await MigrationService.getInstance().applyMigration(runnable);
        applied += 1;
    }

    if (applied > 0) {
        consoleLog(`Applied ${applied} shipped core migration(s) for ${from ?? '(fresh)'} → ${version}.`);
    }
    return applied;
}
