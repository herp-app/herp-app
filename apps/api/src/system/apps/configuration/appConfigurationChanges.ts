import type { ConfigChangeKind, IConfigChange, IMigrationOperation } from 'herp-types';
import MigrationService from '../../migrations/MigrationService.js';
import type MigrationExecutor from '../../migrations/MigrationExecutor.js';
import { selectionEntriesOf } from '../../features/deliveryUnits.js';
import { appConfigurationGroups, type IAppConfigurationGroupsOptions, type ServiceConfiguration } from './appConfigurationGroups.js';

/**
 * @file What installing an app's configuration would actually change.
 *
 * An app delivers its bundle as state — the config files as they currently are — and the core
 * derives idempotent `ensure*` operations from them. On a first install every one of them does
 * something. On an update almost none of them do, and without saying which, a review lists the whole
 * package and leaves the operator to guess whether a two-file change is a two-file change.
 *
 * The alternative would be to make the app author maintain per-version operation lists by hand.
 * That is the thing this whole delivery model exists to avoid, so the answer is worked out here.
 *
 * A document that only adds entries to an object of another unit is a dock: in a bundle the app
 * does not own, or a feature's dock into an object of the core or of another feature of its own
 * bundle. It is marked as such, so the review can say "adds to" instead of "changes". The answer is
 * one entry per delivered document, in the same order: changes[i] describes configurations[i]. Two
 * documents of one hid (an owner and a dock) get an answer each, from the operations of their own
 * group. A document of a feature names that feature.
 */

/** An operation is stronger than another if it says more about what will happen. */
const RANK: Record<ConfigChangeKind, number> = { unchanged: 0, unknown: 1, update: 2, create: 3 };

const stronger = (a: ConfigChangeKind, b: ConfigChangeKind): ConfigChangeKind => (RANK[b] > RANK[a] ? b : a);

/** Two verdicts as one, the stronger. Undefined while there is none. */
function combined(a: ConfigChangeKind | undefined, b: ConfigChangeKind | undefined): ConfigChangeKind | undefined {
    if (a === undefined) {
        return b;
    }
    return b === undefined ? a : stronger(a, b);
}

/** Where an operation's verdict goes: to an object of its own group, or to a field it links. */
interface IOrigin {
    hid: string;
    /** Whether the operation is the object's own (its ensure), not a link into it. */
    own: boolean;
    /** A field an entity links: its verdict counts for that field wherever it is delivered. */
    linkedField: boolean;
}


/**
 * Classify every config object an app ships by what installing it would do.
 *
 * The unit is the config object, not the operation, because that is what an app author wrote and
 * what an operator reads. One object can produce several operations — an entity yields its own
 * `ensureEntity` plus one dock per field it lists — so the object's verdict is the strongest of
 * them, with one exception that matters: an object whose *own* operation says it already exists is
 * never reported as created just because something was docked into it. It changed; it is not new.
 *
 * A document's verdict comes from the operations of its own group (keyed by group and hid). The
 * link of a field into an entity counts for the entity of its own group, and for the linked field
 * wherever it is delivered.
 */
export async function appConfigurationChanges(
    configurations: Array<ServiceConfiguration>,
    /** The bundle hid of the app's manifest: its own bundle, every other one it only docks into. */
    ownBundle: string,
    /** The executor to ask. Injectable so a test can point one at a temporary configuration tree. */
    executor: MigrationExecutor = MigrationService.getInstance().executor,
    /** The whole package, when `configurations` is the selection of a run: the roles come from it. */
    options: IAppConfigurationGroupsOptions = {},
): Promise<Array<IConfigChange>> {
    const { groups } = await appConfigurationGroups(configurations, ownBundle, options);
    const entries = selectionEntriesOf(configurations, ownBundle, options.package ?? configurations);
    /** The verdict of an object in a group, by `<group>|<hid>`. */
    const verdicts = new Map<string, ConfigChangeKind>();
    /** What the links of a field into entities say about the field, by its hid. */
    const linked = new Map<string, ConfigChangeKind>();
    /** The group of the document at each position; none for a document no group holds. */
    const groupAt = new Map<number, number>();

    for (const [index, group] of groups.entries()) {
        group.positions.forEach((position) => groupAt.set(position, index));
        const kinds = await executor.classifyOperations(group.operations);

        // An operation names its object by hid, except the dock, which names the entity by name.
        const entityHidByName = new Map<string, string>();
        for (const configuration of group.configurations) {
            if (configuration.type === 'entity' && configuration.name) {
                entityHidByName.set(String(configuration.name), String(configuration._hid));
            }
        }

        group.operations.forEach((operation, at) => {
            const kind = kinds[at];

            for (const { hid, own, linkedField } of originsOf(operation, entityHidByName)) {
                // A dock creating a link does not make the entity new — only its own operation can.
                const contribution = !own && kind === 'create' ? 'update' : kind;
                if (linkedField) {
                    linked.set(hid, combined(linked.get(hid), contribution) ?? contribution);
                } else {
                    const key = `${index}|${hid}`;
                    verdicts.set(key, combined(verdicts.get(key), contribution) ?? contribution);
                }
            }
        });
    }

    // Shipped objects an operation never mentioned would silently vanish from the review; they are
    // reported as unknown, which is what they are.
    return configurations.map((configuration, position) => {
        const hid = String(configuration._hid ?? '');
        const index = groupAt.get(position);
        const kind = combined(index === undefined ? undefined : verdicts.get(`${index}|${hid}`), linked.get(hid)) ?? 'unknown';
        // A dock never creates what it docks into: the object is another unit's and is there already,
        // or the install is refused before it. What a dock would add reads as an update.
        const change: IConfigChange = index !== undefined && groups[index].role === 'dock'
            ? { hid, kind: kind === 'create' ? 'update' : kind, dock: true }
            : { hid, kind };
        const feature = entries[position].unit.feature;
        if (feature !== undefined) {
            change.feature = feature;
        }
        return change;
    });
}


/**
 * Which config objects an operation speaks about, and whether it is that object's own.
 *
 * `ensureFieldInEntity` is the only one that speaks about two: it links a field into an entity, so
 * it changes the entity's field list and concerns the field. Neither is "its own" — the operation
 * belongs to the relationship, not to either end.
 */
function originsOf(operation: IMigrationOperation, entityHidByName: Map<string, string>): Array<IOrigin> {
    const params = operation.params as Record<string, unknown>;

    if (operation.action === 'ensureFieldInEntity') {
        const entityHid = entityHidByName.get(String(params.entity ?? ''));
        const fieldHid = String(params.field ?? '');

        return [
            ...(entityHid ? [{ hid: entityHid, own: false, linkedField: false }] : []),
            ...(fieldHid ? [{ hid: fieldHid, own: false, linkedField: true }] : []),
        ];
    }

    const hid = String(params._hid ?? '');
    return hid ? [{ hid, own: true, linkedField: false }] : [];
}
