import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Form as a registered configuration type: the keys its `ensureForm` writer persists, its
 * lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a form hid from FormService
 * and caches it, so outputs carry populated forms as before. FormService builds the params of a
 * designer save from these keys (`ConfigTypeRegistry.toParams`), so they are the one list of what a
 * form save sends. Pure: the schema class and FormService are reached lazily.
 */

export const formConfigType = defineConfigType({
    info: configTypeInfo("form"),
    noun: "form", nounCapitalized: "Form",
    schema: async () => (await import("./FormSchema.js")).default,
    runtime: async () => {
        const { default: FormService } = await import("./FormService.js");
        return {
            reload: () => FormService.getInstance().reload(),
            getById: (hid: string) => FormService.getInstance().getFormById(hid),
        };
    },
    lifecycle: { slot: "form" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // Unless noted, a create writes a key when it is truthy; an update writes each value sent as it is.
            // An update deletes the description for a cleared one (null or ""), so a description cleared in the designer leaves the yml.
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "headerTitle" },
            // The host presentation defaults of the form's fields (FieldDesignMode, LabelPlacement):
            // a create leaves them out when unset, an update deletes a cleared one.
            { key: "defaultFieldDesign", keepEmpty: "nullOrEmptyString", onCreate: "nullOrEmptyString" },
            { key: "defaultLabelPlacement", keepEmpty: "nullOrEmptyString", onCreate: "nullOrEmptyString" },
            { key: "entity", reference: true }, { key: "layouts" },
            // The menus of the section header: a list of hids, sent item by item as strings.
            { key: "actions", reference: "each" },
            // The order of the header actions: tokens ("save", "saveBack") and menu hids, sent as they are.
            { key: "actionLayout" },
            // Written only when it declares a key; an update deletes the key when it is cleared.
            { key: "contextSchema", keepEmpty: "noKeys", onCreate: "noKeys" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
