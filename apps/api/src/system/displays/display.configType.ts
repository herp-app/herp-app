import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Display as a registered configuration type: the keys its `ensureDisplay` writer persists,
 * its lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a display hid from
 * DisplayService and caches it, so outputs carry populated displays as before. DisplayService
 * builds the params of a designer save from these keys (`ConfigTypeRegistry.toParams`), so they are
 * the one list of what a display save sends. `layouts` and `actions` are configuration lists a delivery merges
 * additively (configurationListMerge). Pure: the schema class and DisplayService are reached lazily.
 */

export const displayConfigType = defineConfigType({
    info: configTypeInfo("display"),
    noun: "display", nounCapitalized: "Display",
    schema: async () => (await import("./DisplaySchema.js")).default,
    runtime: async () => {
        const { default: DisplayService } = await import("./DisplayService.js");
        return {
            reload: () => DisplayService.getInstance().reload(),
            getById: (hid: string) => DisplayService.getInstance().getDisplayById(hid),
        };
    },
    lifecycle: { slot: "display" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // Unless noted, a create writes a key when it is truthy; an update writes each value sent as it is.
            // An update deletes the description for a cleared one (null or ""), so a description cleared in the designer leaves the yml.
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "headerTitle" },
            // A LabelPlacement default for the display's fields: a create leaves it out when unset.
            { key: "defaultLabelPlacement", keepEmpty: "nullOrEmptyString", onCreate: "nullOrEmptyString" },
            // Opt-in, stored only as true: an update deletes the key for false, a create writes only true.
            { key: "hideEmptyFields", keepEmpty: "falsy" },
            // The placements are a configuration list: a delivery merges its own in and keeps the ones of the instance.
            { key: "entity", reference: true }, { key: "layouts", merge: "slotList" },
            // The menus of the section header: a list of hids, sent item by item as strings. A delivery merges it too.
            { key: "actions", reference: "each", merge: "refList" },
            // Written only when it declares a key; an update deletes the key when it is cleared.
            { key: "contextSchema", keepEmpty: "noKeys", onCreate: "noKeys" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
