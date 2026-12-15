import type { IMigrationOperation, IAppInstallationData } from 'herp-types';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { bundleToEnsureOperations } from '../../migrations/bundleToEnsureOperations.js';
import { ownedBundlesOf, selectionEntriesOf, unitKey, unitOfKey, type DeliveryRole, type IDeliveryUnit, type ISelectedEntry } from '../../features/deliveryUnits.js';
import { allowedUnitsOf, requirementSourceOf } from '../../features/requirementGraph.js';
import { FEATURE_TYPE } from 'herp-types';
import { systemBundleOf } from '../../bundles/systemBundles.js';

/**
 * @file Groups the configurations an app ships into the groups it is applied in. Each group gets
 * the ensure operations that bundleToEnsureOperations builds from it. Applying an app and reviewing
 * it both use these groups.
 *
 * Per unit: the role of every document comes from the unit model of the whole package
 * (deliveryUnits.selectionEntriesOf). Every owner document of one own bundle goes into one owner
 * group, the core and every selected feature together. So the features are written right after
 * the bundle, before any document. Every dock goes into a dock group of its object's bundle and its
 * delivering unit: a dock into a bundle of another party, and a dock of a unit into an object of
 * another unit of an own bundle. All owner groups come first, then the dock groups in their
 * delivered order. A package without features has one owner group per own bundle and one dock
 * group per foreign bundle.
 *
 * The order of `requires`: the owner groups come in the order of what their units require, and
 * inside an owner group every feature yml comes after the ymls of the features it needs. The
 * requires are read from the whole package. Owner groups that need each other in a circle keep
 * their delivered order, as does everything no requirement decides. So a run that breaks does not
 * leave a feature yml in the tree without the ymls of the features it requires, unless owner groups
 * need each other in a circle. A package without `requires` and without features keeps its
 * delivered order.
 */

export type ServiceConfiguration = NonNullable<IAppInstallationData['configurations']>[number];

/** One group of shipped configuration, and the operations it amounts to. */
export interface IAppConfigurationGroup {
    bundleHid: string;
    bundleName: string;
    /**
     * Whether the bundle is the app's own: the bundle of its manifest, or one whose bundle config it
     * ships. A dock group of a feature into an object of its own bundle is owned too.
     */
    owned: boolean;
    /**
     * How the group is captured and applied. `owner`: it delivers its objects, and their operations
     * write the key `feature`. `dock`: it only adds entries to objects of another unit, and its
     * operations never touch the key.
     */
    role: DeliveryRole;
    /** The unit that delivers a dock group. An owner group holds every selected unit of its bundle and has none. */
    unit?: IDeliveryUnit;
    configurations: Array<ServiceConfiguration>;
    /** The position of each of its configurations in the delivered list, in the same order. */
    positions: Array<number>;
    operations: Array<IMigrationOperation>;
}

/** How the groups are asked. */
export interface IAppConfigurationGroupsOptions {
    /**
     * The whole package, when the delivered configurations are the selection of a run (deliveryPlan).
     * The roles come from it. Left out, the delivered configurations are the whole package.
     */
    package?: ReadonlyArray<ServiceConfiguration>;
}

/** A group while it is collected. */
interface ICollected {
    bundleHid: string;
    role: DeliveryRole;
    unit?: IDeliveryUnit;
    configurations: Array<ServiceConfiguration>;
    positions: Array<number>;
}

/**
 * Turn what an app ships into the operations that would apply it, grouped by bundle and role.
 *
 * Shared between applying an installation and reviewing one, because they have to agree: the review
 * says what the install will do, and it can only say that by asking the same question of the same
 * operations. Anything derived twice would eventually derive differently.
 *
 * Grouped by bundle because an app may legitimately deliver into more than one — its own, plus
 * bundles of other parties it docks into, such as masterdata. A group whose bundle is neither
 * shipped nor known is reported rather than dropped; the caller decides what that means.
 *
 * The owner groups come first, each after the owner groups its units require, else in their
 * delivered order: a dock places what the app delivers (a field into an entity, a placement into a
 * form), and that must exist by then. Inside an owner group the feature ymls come dependency first,
 * each taking the place of a feature yml with its position, so the positions still name the
 * delivered documents. The dock groups follow in their delivered order. One delivering unit gets
 * one dock group per bundle, so the review can answer each unit's dock on its own.
 *
 * @param ownBundle the bundle hid of the app's manifest
 */
export async function appConfigurationGroups(
    configurations: Array<ServiceConfiguration>,
    ownBundle: string,
    options: IAppConfigurationGroupsOptions = {},
): Promise<{ groups: Array<IAppConfigurationGroup>; unresolved: Array<string> }> {
    const collected = new Map<string, ICollected>();
    const unresolved: Array<string> = [];
    const ownedBundles = ownedBundlesOf(configurations, ownBundle);
    const entries = selectionEntriesOf(configurations, ownBundle, options.package ?? configurations);

    for (const [position, configuration] of configurations.entries()) {
        // A bundle config is keyed by its own hid, everything else by the bundle it points at.
        const bundleHid = configuration.type === 'bundle'
            ? String(configuration._hid ?? '')
            : String(configuration.bundle ?? '');

        if (!bundleHid) {
            unresolved.push(`${configuration.type} ${configuration.name ?? ''} has no bundle`);
            continue;
        }

        const { role, unit } = entries[position];
        const key = role === 'owner' ? `owner|${bundleHid}` : `dock|${bundleHid}|${unit.bundle}|${unit.feature ?? ''}`;
        const group = collected.get(key);
        if (group) {
            group.configurations.push(configuration);
            group.positions.push(position);
        } else {
            collected.set(key, { bundleHid, role, ...(role === 'dock' ? { unit } : {}), configurations: [configuration], positions: [position] });
        }
    }

    const needed = neededUnitsIn(options.package ?? configurations);
    for (const group of collected.values()) {
        if (group.role === 'owner') {
            putFeatureYmlsDependencyFirst(group, entries, needed);
        }
    }

    const groups: Array<IAppConfigurationGroup> = [];

    // Looked up only when a group needs it — an app that ships the bundle it delivers into has
    // already said its name, and that is the common case.
    let knownBundles: Array<{ _hid?: unknown; name?: unknown }> | undefined;
    // A bundle that cannot be named is reported once, though an owner group and dock groups may point at it.
    const reported = new Set<string>();

    for (const group of collected.values()) {
        const { bundleHid } = group;
        const shippedBundle = configurations.find((configuration) => configuration.type === 'bundle' && String(configuration._hid ?? '') === bundleHid);
        if (!shippedBundle) {
            knownBundles ??= await ConfigurationService.getInstance().getConfigurationsByType('bundle');
        }
        const knownBundle = knownBundles?.find((bundle) => String(bundle._hid) === bundleHid);
        // A bundle the system provides in code has no yml on an instance: its name comes from the system.
        const bundleName = String(shippedBundle?.name ?? knownBundle?.name ?? systemBundleOf({ hid: bundleHid })?.name ?? '');

        if (!bundleName) {
            if (!reported.has(bundleHid)) {
                reported.add(bundleHid);
                unresolved.push(`bundle "${bundleHid}" is neither shipped by the app nor known to this instance`);
            }
            continue;
        }

        groups.push({
            bundleHid,
            bundleName,
            owned: ownedBundles.has(bundleHid),
            role: group.role,
            ...(group.unit ? { unit: group.unit } : {}),
            configurations: group.configurations,
            positions: group.positions,
            operations: bundleToEnsureOperations(group.configurations, bundleName, bundleHid, { delivery: group.role }),
        });
    }

    const owners = dependencyFirst(groups.filter((group) => group.role === 'owner'), (group, other) => groupNeeds(group, other, entries, needed));
    return { groups: [...owners, ...groups.filter((group) => group.role === 'dock')], unresolved };
}

/** What a unit needs, as unitKey: itself, the core of its bundle, and what the requires of these reach. */
type NeededUnits = (unit: IDeliveryUnit) => ReadonlySet<string>;

/** What each unit needs, by the requires its yml states in the package. A unit without a yml there declares nothing. */
function neededUnitsIn(whole: ReadonlyArray<ServiceConfiguration>): NeededUnits {
    const source = requirementSourceOf({ packages: [whole], documents: [] });
    const known = new Map<string, ReadonlySet<string>>();
    return (unit) => {
        const key = unitKey(unit);
        const found = known.get(key) ?? allowedUnitsOf(unit, source);
        known.set(key, found);
        return found;
    };
}

/**
 * Puts the feature ymls of an owner group dependency first. Each takes the place of a feature yml
 * in the group, and its position moves with it. The other documents keep their places: the
 * operations write every feature yml before the first document anyway.
 */
function putFeatureYmlsDependencyFirst(group: ICollected, entries: ReadonlyArray<ISelectedEntry>, needed: NeededUnits): void {
    const places = group.configurations.flatMap((configuration, at) => (configuration.type === FEATURE_TYPE ? [at] : []));
    const unitAt = (at: number): IDeliveryUnit => entries[group.positions[at]].unit;
    const ordered = dependencyFirst(places, (at, other) => needed(unitAt(at)).has(unitKey(unitAt(other))));
    const configurations = ordered.map((at) => group.configurations[at]);
    const positions = ordered.map((at) => group.positions[at]);
    places.forEach((at, index) => {
        group.configurations[at] = configurations[index];
        group.positions[at] = positions[index];
    });
}

/** Whether a unit of an owner group needs a unit of the bundle of another owner group. */
function groupNeeds(group: IAppConfigurationGroup, other: IAppConfigurationGroup, entries: ReadonlyArray<ISelectedEntry>, needed: NeededUnits): boolean {
    return group.positions.some((position) => [...needed(entries[position].unit)].some((key) => unitOfKey(key).bundle === other.bundleHid));
}

/**
 * The items dependency first: each comes after every item it needs, directly or through other
 * items, and those come in their order in the list. Items that need each other in a circle keep
 * their order among themselves, and so does everything no need decides. Exported for its spec.
 */
export function dependencyFirst<T>(items: ReadonlyArray<T>, needs: (item: T, other: T) => boolean): Array<T> {
    // reaches[i][j]: item i needs item j, directly or through other items.
    const reaches = items.map((item, i) => items.map((other, j) => i !== j && needs(item, other)));
    items.forEach((_through, k) => reaches.forEach((row, i) => row.forEach((_reached, j) => {
        row[j] = row[j] || (reaches[i][k] && reaches[k][j]);
    })));
    const placed = new Set<number>();
    const ordered: Array<T> = [];
    const place = (i: number): void => {
        if (placed.has(i)) {
            return;
        }
        const circle = items.flatMap((_item, j) => (j === i || (reaches[i][j] && reaches[j][i]) ? [j] : []));
        circle.forEach((j) => placed.add(j));
        items.forEach((_item, j) => {
            if (reaches[i][j] && !circle.includes(j)) {
                place(j);
            }
        });
        circle.forEach((j) => ordered.push(items[j]));
    };
    items.forEach((_item, i) => place(i));
    return ordered;
}
