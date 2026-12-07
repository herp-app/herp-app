import MigrationService from '../../migrations/MigrationService.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import AdministrationError from '../../systemLogMessages/AdministrationError.js';
import { consoleError } from '../../utils/helper.js';
import { appConfigurationGroups, type IAppConfigurationGroupsOptions, type ServiceConfiguration } from './appConfigurationGroups.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Applies the bundle configurations an app ships in its install manifest. Each group runs as
 * ensure operations, one group after the other: the owner documents of the app's own bundles as
 * their owner, then the docks, into the bundles of other parties and of one unit into an object of
 * another unit of an own bundle (appConfigurationGroups). A run that delivers a selection of the
 * package passes the whole package, so the roles come from it.
 */

/**
 * Apply the bundle configuration an app ships in its install manifest.
 *
 * The app delivers plain config objects — its current state — and the core derives the
 * `ensure*` operations from them here, via the same {@link bundleToEnsureOperations} that backs the
 * export-bundle-migration CLI (cli/exportBundleMigration.ts). That keeps an app free of generated
 * operation lists. The app maintains readable config ymls. Sequencing, `_mid` and change detection
 * stay where they belong, with the core.
 *
 * Configurations are grouped by bundle because an app may legitimately deliver into more than
 * one: its own, plus bundles of other parties it docks into, such as masterdata. Each group is
 * applied through {@link MigrationService.applyConfigurationOperations}, which merges into existing
 * config and is idempotent — a re-install that changes nothing writes nothing. Lists (placements,
 * actions, columns, enum items) merge additively, so what the instance or another app added stays.
 *
 * A group's bundle name comes from the shipped bundle config when the app owns the bundle, and
 * from the local configuration when it only extends an existing one. A bundle that is neither
 * shipped nor known is an error for that group alone.
 *
 * Best-effort by design, mirroring {@link applyAppMigrations}: a failing group is logged and the
 * installation continues, because the app is already flagged installed and must still receive
 * its credentials. Sequential rather than parallel is mandatory — `_getNextSequence` reads disk
 * between iterations, so concurrent applies would compute duplicate sequence numbers.
 */
export async function applyAppConfigurations(
    /** The app delivering: its name for the messages, the bundle of its manifest as its own. */
    app: { name: string; bundle: string },
    configurations?: Array<ServiceConfiguration>,
    onOperation?: MigrationProgress,
    /** The whole package, when `configurations` is the selection of a run (deliveryPlan). */
    options: IAppConfigurationGroupsOptions = {},
): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    const { groups, unresolved } = await appConfigurationGroups(configurations, app.bundle, options);
    const failures: Array<string> = [...unresolved];

    for (const group of unresolved) {
        consoleError('App configuration skipped', group);
    }

    for (const group of groups) {
        try {
            // Applied without persisting a migration: the operations describe exactly what the
            // app's config files already say, and a second copy in the configuration tree would
            // only compete with them for being the truth.
            await MigrationService.getInstance().applyConfigurationOperations(group.operations, onOperation);
        } catch (e) {
            const message = errorMessage(e);
            consoleError('App configuration failed', message);
            failures.push(`${group.bundleName}: ${message}`);
        }
    }

    // A migration aborts at its first failing operation, so a partially applied bundle is the norm
    // rather than the exception here — the remaining objects simply never get written. Reporting
    // that is not optional: the operator would otherwise see a successful installation and find out
    // through a half-configured UI. Every bundle is attempted first so one call names every problem.
    if (failures.length) {
        throw new AdministrationError({
            message: `The configuration of "${app.name}" was only applied in part. `
                + `A migration stops at its first failing operation, so everything after it is missing. `
                + `Affected: ${failures.join(' | ')}`,
            readableOnUi: true,
            variant: 'error',
            source: 'applyAppConfigurations',
        });
    }
}
