import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Menu as a registered configuration type: the keys its `ensureMenu` writer persists, its
 * lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a menu hid from
 * MenuService and caches it, so outputs carry populated menus (a parent, the actions of a view or
 * a timeline) as before. MenuService builds the params of a designer save from these keys
 * (`ConfigTypeRegistry.toParams`), so they are the one list of what a menu save sends. Pure: the
 * schema class and MenuService are reached lazily.
 */

export const menuConfigType = defineConfigType({
    info: configTypeInfo("menu"),
    noun: "menu", nounCapitalized: "Menu",
    schema: async () => (await import("./MenuSchema.js")).default,
    runtime: async () => {
        const { default: MenuService } = await import("./MenuService.js");
        return {
            reload: () => MenuService.getInstance().reload(),
            getById: (hid: string) => MenuService.getInstance().getMenuById(hid),
        };
    },
    lifecycle: { slot: "menu" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            { key: "tabLabel" }, { key: "icon" }, { key: "parent", reference: true },
            // A create writes both right after the label, a missing or null value as 0 and as an empty action.
            { key: "weight", createDefault: () => 0 },
            { key: "action", createDefault: () => ({}) },
            { key: "hiddenInLeftSidebar" }, { key: "tooltip" },
            // A list: a create writes only a non-empty one, an update deletes the key for anything else (a designer empties it to []).
            { key: "prefill", keepEmpty: "notNonEmptyArray", onCreate: "notNonEmptyArray" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
