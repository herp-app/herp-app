import type { IMigrationOperation, IAppInstallationData } from 'herp-types';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { bundleToEnsureOperations } from '../../migrations/bundleToEnsureOperations.js';

/**
 * @file Groups the configurations an app ships by bundle. Each group gets the ensure operations
 * that bundleToEnsureOperations builds from it. Applying an app and reviewing it both use these
 * groups. A group is the app's own when it is the bundle of its manifest or ships its bundle config:
 * it is delivered as its owner. Any other group is a dock into the bundle of another party. The own
 * groups come first.
 */

export type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/** One bundle's worth of shipped configuration, and the operations it amounts to. */
export interface IAppConfigurationGroup {
    bundleHid: string;
    bundleName: string;
    /**
     * Whether the bundle is the app's own: the bundle of its manifest, or one whose bundle config it
     * ships. A group that is not owned is a dock: it only adds entries to what another party delivers.
     */
    owned: boolean;
    configurations: Array<ServiceConfiguration>;
    operations: Array<IMigrationOperation>;
}

/**
 * The bundles an app delivers as their owner: the bundle of its manifest and every bundle whose
 * bundle config it ships. What it delivers into any other bundle is a dock.
 */
export function ownedBundlesOf(configurations: ReadonlyArray<ServiceConfiguration>, ownBundle: string): Set<string> {
    const owned = new Set<string>([String(ownBundle)]);
    for (const configuration of configurations) {
        if (configuration.type === 'bundle' && configuration._hid) {
            owned.add(String(configuration._hid));
        }
    }
    return owned;
}

/**
 * Turn what an app ships into the operations that would apply it, grouped per bundle.
 *
 * Shared between applying an installation and reviewing one, because they have to agree: the review
 * says what the install will do, and it can only say that by asking the same question of the same
 * operations. Anything derived twice would eventually derive differently.
 *
 * Grouped by bundle because an app may legitimately deliver into more than one — its own, plus
 * bundles of other parties it docks into, such as masterdata. A group whose bundle is neither
 * shipped nor known is reported rather than dropped; the caller decides what that means.
 *
 * The own groups come first, in their delivered order: a dock places what the app delivers in its
 * own bundle (a field into an entity, a placement into a form), and that must exist by then.
 *
 * @param ownBundle the bundle hid of the app's manifest
 */
export async function appConfigurationGroups(
    configurations: Array<ServiceConfiguration>,
    ownBundle: string,
): Promise<{ groups: Array<IAppConfigurationGroup>; unresolved: Array<string> }> {
    const byBundle = new Map<string, Array<ServiceConfiguration>>();
    const unresolved: Array<string> = [];
    const ownedBundles = ownedBundlesOf(configurations, ownBundle);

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

    const groups: Array<IAppConfigurationGroup> = [];

    // Looked up only when a group needs it — an app that ships the bundle it delivers into has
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
            unresolved.push(`bundle "${bundleHid}" is neither shipped by the app nor known to this instance`);
            continue;
        }

        const owned = ownedBundles.has(bundleHid);
        groups.push({
            bundleHid,
            bundleName,
            owned,
            configurations: group,
            operations: bundleToEnsureOperations(group, bundleName, bundleHid, { delivery: owned ? 'owner' : 'dock' }),
        });
    }

    // Stable: the own groups keep their delivered order, the docks follow in theirs.
    return { groups: [...groups.filter((group) => group.owned), ...groups.filter((group) => !group.owned)], unresolved };
}
