import type { ConfigChangeKind, IConfigChange, IMigrationOperation } from 'herp-types';
import MigrationService from '../../migrations/MigrationService.js';
import type MigrationExecutor from '../../migrations/MigrationExecutor.js';
import { appConfigurationGroups, type ServiceConfiguration } from './appConfigurationGroups.js';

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
 * An object in a bundle the app does not own is a dock: the app only adds entries to it. It is
 * marked as such, so the review can say "adds to" instead of "changes".
 */

/** An operation is stronger than another if it says more about what will happen. */
const RANK: Record<ConfigChangeKind, number> = { unchanged: 0, unknown: 1, update: 2, create: 3 };

const stronger = (a: ConfigChangeKind, b: ConfigChangeKind): ConfigChangeKind => (RANK[b] > RANK[a] ? b : a);


/**
 * Classify every config object an app ships by what installing it would do.
 *
 * The unit is the config object, not the operation, because that is what an app author wrote and
 * what an operator reads. One object can produce several operations — an entity yields its own
 * `ensureEntity` plus one dock per field it lists — so the object's verdict is the strongest of
 * them, with one exception that matters: an object whose *own* operation says it already exists is
 * never reported as created just because something was docked into it. It changed; it is not new.
 */
export async function appConfigurationChanges(
    configurations: Array<ServiceConfiguration>,
    /** The bundle hid of the app's manifest: its own bundle, every other one it only docks into. */
    ownBundle: string,
    /** The executor to ask. Injectable so a test can point one at a temporary configuration tree. */
    executor: MigrationExecutor = MigrationService.getInstance().executor,
): Promise<Array<IConfigChange>> {
    const { groups } = await appConfigurationGroups(configurations, ownBundle);
    const changes = new Map<string, ConfigChangeKind>();
    const docked = new Set<string>();

    for (const group of groups) {
        const kinds = await executor.classifyOperations(group.operations);

        // An operation names its object by hid, except the dock, which names the entity by name.
        const entityHidByName = new Map<string, string>();
        for (const configuration of group.configurations) {
            if (configuration.type === 'entity' && configuration.name) {
                entityHidByName.set(String(configuration.name), String(configuration._hid));
            }
            if (!group.owned) {
                docked.add(String(configuration._hid ?? ''));
            }
        }

        group.operations.forEach((operation, index) => {
            const kind = kinds[index];

            for (const [hid, own] of originsOf(operation, entityHidByName)) {
                const current = changes.get(hid);
                // A dock creating a link does not make the entity new — only its own operation can.
                const contribution = !own && kind === 'create' ? 'update' : kind;
                changes.set(hid, current === undefined ? contribution : stronger(current, contribution));
            }
        });
    }

    // Shipped objects an operation never mentioned would silently vanish from the review; they are
    // reported as unknown, which is what they are.
    return configurations.map((configuration) => {
        const hid = String(configuration._hid ?? '');
        const kind = changes.get(hid) ?? 'unknown';
        // A dock never creates what it docks into: the object is another party's and is there already,
        // or the install is refused before it. What a dock would add reads as an update.
        return docked.has(hid) ? { hid, kind: kind === 'create' ? 'update' : kind, dock: true } : { hid, kind };
    });
}


/**
 * Which config objects an operation speaks about, and whether it is that object's own.
 *
 * `ensureFieldInEntity` is the only one that speaks about two: it links a field into an entity, so
 * it changes the entity's field list and concerns the field. Neither is "its own" — the operation
 * belongs to the relationship, not to either end.
 */
function originsOf(
    operation: IMigrationOperation,
    entityHidByName: Map<string, string>,
): Array<[hid: string, own: boolean]> {
    const params = operation.params as Record<string, unknown>;

    if (operation.action === 'ensureFieldInEntity') {
        const entityHid = entityHidByName.get(String(params.entity ?? ''));
        const fieldHid = String(params.field ?? '');

        return [
            ...(entityHid ? [[entityHid, false] as [string, boolean]] : []),
            ...(fieldHid ? [[fieldHid, false] as [string, boolean]] : []),
        ];
    }

    const hid = String(params._hid ?? '');
    return hid ? [[hid, true]] : [];
}
