import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Timeline as a registered configuration type (BC plan step 3, B3a/B3b): the keys its
 * `ensureTimeline` writer persists, its lifecycle slot and its owning service. Linkable, capture
 * position and folder come from its herp-types CONFIG_TYPES row: `"server"` — server code resolves
 * a timeline hid through `Resolver.resolveServer`, `Resolver.resolve` refuses it, so no form,
 * display, layout or menu output ever carries one (the web loads timelines through
 * TimelineResolver and its target-entity gate). Never cached by the Resolver: the owner is a cheap
 * in-memory lookup, and a deleted timeline stops resolving at once (design C5). Pure: the schema
 * class and TimelineConfigService are reached lazily.
 */

export const timelineConfigType = defineConfigType({
    info: configTypeInfo("timeline"),
    noun: "timeline", nounCapitalized: "Timeline",
    cache: false,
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
