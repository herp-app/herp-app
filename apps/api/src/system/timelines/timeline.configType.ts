import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import type { IConfigKeyRule } from "../configTypes/keyRules.js";
import type { IListBody } from "../configTypes/configurationListMerge.js";

/**
 * @file Timeline as a registered configuration type: the keys its
 * `ensureTimeline` writer persists, its lifecycle slot and its owning service. Linkable, capture
 * position and folder come from its herp-types CONFIG_TYPES row: `"server"` — server code resolves
 * a timeline hid through `Resolver.resolveServer`, `Resolver.resolve` refuses it, so no form,
 * display, layout or menu output ever carries one (the web loads timelines through
 * TimelineResolver and its target-entity gate). Never cached by the Resolver: the owner is a cheap
 * in-memory lookup, and a deleted timeline stops resolving at once. The page size and the collapse
 * counts reach the yml. A count or a description cleared in the designer leaves it. Pure: the
 * schema class and TimelineConfigService are reached lazily.
 * The sources other entities add to a timeline (`sources.plugins`) are a configuration list a
 * delivery merges additively (configurationListMerge). The timeline describes that list here.
 */

/**
 * The lists inside the sources of a timeline, for the merge of a delivery: the sources other
 * entities add (`plugins`), told apart by their entity. `versions` and `comments` are plain keys.
 */
const TIMELINE_SOURCE_LISTS: IListBody = { lists: { plugins: { hid: "entity" } } };

/**
 * A count of the feed (page size, collapse threshold, entries visible around a collapsed run): 0
 * is a valid count, so a create writes every value but a cleared one (null or ""), and an update
 * deletes the key for a cleared value, so the schema default applies again.
 */
function count(key: string): IConfigKeyRule {
    return { key, onCreate: "nullOrEmptyString", keepEmpty: "nullOrEmptyString" };
}

export const timelineConfigType = defineConfigType({
    info: configTypeInfo("timeline"),
    noun: "timeline", nounCapitalized: "Timeline",
    cache: false,
    schema: async () => (await import("./TimelineSchema.js")).default,
    runtime: async () => {
        const { default: TimelineConfigService } = await import("./TimelineConfigService.js");
        return {
            reload: () => TimelineConfigService.getInstance().reload(),
            getById: (hid: string) => TimelineConfigService.getInstance().getTimelineById(hid),
        };
    },
    lifecycle: { slot: "timeline" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // Created in TimelineSchema's order, the order in which the load's save-back writes the timelines.
            // An update deletes the description for a cleared one (null or ""), as it does a cleared count.
            { key: "description", keepEmpty: "nullOrEmptyString" },
            count("pageSize"), count("collapseThreshold"), count("collapseVisibleBefore"), count("collapseVisibleAfter"),
            // The sources other entities add (`sources.plugins`) are a configuration list: a delivery
            // merges its own in and keeps the ones of the instance and of other apps.
            { key: "target", reference: true }, { key: "sources", merge: TIMELINE_SOURCE_LISTS }, { key: "actions" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
