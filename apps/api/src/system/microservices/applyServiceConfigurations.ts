import type { IServiceInstallationData } from 'herp-types';
import MigrationService from '../migrations/MigrationService.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { captureBundle } from '../migrations/captureBundle.js';
import type { MigrationProgress } from '../migrations/MigrationExecutor.js';
import AdministrationError from '../systemLogMessages/AdministrationError.js';
import { consoleError } from '../utils/helper.js';

type ServiceConfiguration = NonNullable<IServiceInstallationData['configurations']>[number];

/**
 * Apply the bundle configuration a service ships in its install manifest.
 *
 * The service delivers plain config objects — its current state — and the core derives the
 * `ensure*` operations from them here, via the same {@link captureBundle} that backs the capture
 * CLI. That keeps a service free of generated operation lists: it maintains readable config ymls,
 * and sequencing, `_mid` and change detection stay where they belong, with the core.
 *
 * Configurations are grouped by bundle because a service may legitimately deliver into more than
 * one: its own, plus shared bundles such as masterdata that several services extend. Each group
 * becomes one migration through {@link MigrationService.createAndApplyMigration}, which merges into
 * existing config (preserving operator edits), tracks the result and is idempotent — a re-install
 * that changes nothing writes nothing.
 *
 * A group's bundle name comes from the shipped bundle config when the service owns the bundle, and
 * from the local configuration when it only extends an existing one. A bundle that is neither
 * shipped nor known is an error for that group alone.
 *
 * Best-effort by design, mirroring {@link applyServiceMigrations}: a failing group is logged and the
 * installation continues, because the service is already flagged installed and must still receive
 * its credentials. Sequential rather than parallel is mandatory — `_getNextSequence` reads disk
 * between iterations, so concurrent applies would compute duplicate sequence numbers.
 */
export async function applyServiceConfigurations(
    serviceName: string,
    configurations?: Array<ServiceConfiguration>,
    onOperation?: MigrationProgress,
): Promise<void> {
    if (!configurations?.length) {
        return;
    }

    // A bundle config is keyed by its own hid, everything else by the bundle it points at.
    const groups = new Map<string, Array<ServiceConfiguration>>();
    for (const configuration of configurations) {
        const bundleHid = configuration.type === 'bundle'
            ? String(configuration._hid ?? '')
            : String(configuration.bundle ?? '');

        if (!bundleHid) {
            consoleError('Service configuration without bundle, skipped', `${configuration.type} ${configuration.name ?? ''}`);
            continue;
        }

        const group = groups.get(bundleHid);
        if (group) {
            group.push(configuration);
        } else {
            groups.set(bundleHid, [configuration]);
        }
    }

    const knownBundles = await ConfigurationService.getInstance().getConfigurationsByType('bundle');
    const failures: Array<string> = [];

    for (const [bundleHid, group] of groups) {
        const shippedBundle = group.find((configuration) => configuration.type === 'bundle');
        const knownBundle = knownBundles.find((bundle) => String(bundle._hid) === bundleHid);
        const bundleName = String(shippedBundle?.name ?? knownBundle?.name ?? '');

        try {
            if (!bundleName) {
                throw new Error(`bundle "${bundleHid}" is neither shipped by the service nor known to this instance`);
            }

            const operations = captureBundle(group, bundleName, bundleHid);
            // Applied without persisting a migration: the operations describe exactly what the
            // service's config files already say, and a second copy in the configuration tree would
            // only compete with them for being the truth.
            await MigrationService.getInstance().applyConfigurationOperations(operations, onOperation);
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            consoleError('Service configuration failed', message);
            failures.push(`${bundleName || bundleHid}: ${message}`);
        }
    }

    // A migration aborts at its first failing operation, so a partially applied bundle is the norm
    // rather than the exception here — the remaining objects simply never get written. Reporting
    // that is not optional: the operator would otherwise see a successful installation and find out
    // through a half-configured UI. Every bundle is attempted first so one call names every problem.
    if (failures.length) {
        throw new AdministrationError({
            message: `The configuration of "${serviceName}" was only applied in part. `
                + `A migration stops at its first failing operation, so everything after it is missing. `
                + `Affected: ${failures.join(' | ')}`,
            readableOnUi: true,
            variant: 'error',
            source: 'applyServiceConfigurations',
        });
    }
}
