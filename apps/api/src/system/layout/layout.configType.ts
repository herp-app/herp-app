import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Layout as a registered configuration type: the keys its `ensureLayout` writer persists, its
 * lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a layout hid from
 * LayoutService and caches it, so outputs carry populated layouts as before. Its slot reloads
 * LayoutService, which rebuilds the embedded layouts with the layouts (LIFECYCLE_OWNERS). No
 * `deleted` rule: the writer leaves a delivered `deleted` alone and compares only the label, the
 * root and the sidebar rail, and a remove deletes the layout's whole file. The `template` marker of the system layouts
 * is no persisted key; LayoutService keeps the system layouts read-only. LayoutService builds the
 * params of a designer save from these keys (`ConfigTypeRegistry.toParams`). Pure: the schema class
 * and LayoutService are reached lazily.
 */

export const layoutConfigType = defineConfigType({
    info: configTypeInfo("layout"),
    noun: "layout", nounCapitalized: "Layout",
    schema: async () => (await import("./LayoutSchema.js")).default,
    runtime: async () => {
        const { default: LayoutService } = await import("./LayoutService.js");
        return {
            reload: () => LayoutService.getInstance().reload(),
            getById: (hid: string) => LayoutService.getInstance().getLayoutById(hid),
        };
    },
    lifecycle: { slot: "layout" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // The region tree: a create writes it when it is truthy; an update writes it as it is sent.
            { key: "root" },
            // The sidebar rail (enabled, sections): written when the layout carries one.
            { key: "sidebarRail" },
        ],
        remove: "unlink", changeKind: "keys",
    },
});
