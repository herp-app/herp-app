import type { IMigrationOperation, IServiceInstallationData } from 'herp-types';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { captureBundle } from '../migrations/captureBundle.js';

export type ServiceConfiguration = NonNullable<IServiceInstallationData['configurations']>[number];

/** One bundle's worth of shipped configuration, and the operations it amounts to. */
export interface IServiceConfigurationGroup {
    bundleHid: string;
    bundleName: string;
    configurations: Array<ServiceConfiguration>;
    operations: Array<IMigrationOperation>;
}

/**
 * Turn what a service ships into the operations that would apply it, grouped per bundle.
 *
 * Shared between applying an installation and reviewing one, because they have to agree: the review
 * says what the install will do, and it can only say that by asking the same question of the same
 * operations. Anything derived twice would eventually derive differently.
 *
 * Grouped by bundle because a service may legitimately deliver into more than one — its own, plus
 * shared bundles such as masterdata that several services extend. A group whose bundle is neither
 * shipped nor known is reported rather than dropped; the caller decides what that means.
 */
export async function serviceConfigurationGroups(
    configurations: Array<ServiceConfiguration>,
): Promise<{ groups: Array<IServiceConfigurationGroup>; unresolved: Array<string> }> {
    const byBundle = new Map<string, Array<ServiceConfiguration>>();
    const unresolved: Array<string> = [];

    for (const configuration of configurations) {
        // A bundle config is keyed by its own hid, everything else by the bundle it points at.
        const bundleHid = configuration.type === 'bundle'
            ? String(configuration._hid ?? '')
            : String(configuration.bundle ?? '');

        if (!bundleHid) {
            unresolved.push(`${configuration.type} ${configuration.name ?? ''} has no bundle`);
            continue;
        }

        const group = byBundle.get(bundleHid);
        if (group) {
            group.push(configuration);
        } else {
            byBundle.set(bundleHid, [configuration]);
        }
    }

    const groups: Array<IServiceConfigurationGroup> = [];

    // Looked up only when a group needs it — a service that ships the bundle it delivers into has
    // already said its name, and that is the common case.
    let knownBundles: Array<{ _hid?: unknown; name?: unknown }> | undefined;

    for (const [bundleHid, group] of byBundle) {
        const shippedBundle = group.find((configuration) => configuration.type === 'bundle');
        if (!shippedBundle) {
            knownBundles ??= await ConfigurationService.getInstance().getConfigurationsByType('bundle');
        }
        const knownBundle = knownBundles?.find((bundle) => String(bundle._hid) === bundleHid);
        const bundleName = String(shippedBundle?.name ?? knownBundle?.name ?? '');

        if (!bundleName) {
            unresolved.push(`bundle "${bundleHid}" is neither shipped by the service nor known to this instance`);
            continue;
        }

        groups.push({
            bundleHid,
            bundleName,
            configurations: group,
            operations: captureBundle(group, bundleName, bundleHid),
        });
    }

    return { groups, unresolved };
}
