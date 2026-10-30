import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Timeline as a registered configuration type (BC plan step 3, B3a): the keys its
 * `ensureTimeline` writer persists, its lifecycle slot and its owning service. Linkable, capture
 * position and folder come from its herp-types CONFIG_TYPES row (not linkable yet: the web loads
 * timelines through TimelineResolver and its target-entity gate). Pure: the schema class and
 * TimelineConfigService are reached lazily.
 */

export const timelineConfigType = defineConfigType({
    info: configTypeInfo("timeline"),
    noun: "timeline", nounCapitalized: "Timeline",
    schema: async () => (await import("./TimelineSchema.js")).default,
    runtime: async () => {
        const { default: TimelineConfigService } = await import("./TimelineConfigService.js");
        return {
            init: () => TimelineConfigService.getInstance().init(),
            reload: () => TimelineConfigService.getInstance().reload(),
            getById: (hid: string) => TimelineConfigService.getInstance().getTimelineById(hid),
        };
    },
    lifecycle: { slot: "timeline" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            { key: "description" }, { key: "target", reference: true }, { key: "sources" }, { key: "actions" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
