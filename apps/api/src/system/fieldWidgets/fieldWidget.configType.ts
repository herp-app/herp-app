import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file FieldWidget as a registered configuration type: the keys its `ensureFieldWidget` writer
 * persists, its lifecycle slot and its owning service. Linkable, capture position and folder come
 * from its herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a field widget hid
 * from FieldWidgetService and caches it, so outputs carry populated field widgets as before.
 * FieldWidgetService builds the params of a designer save from these keys
 * (`ConfigTypeRegistry.toParams`), so they are the one list of what a field widget save sends.
 * Pure: the schema class and FieldWidgetService are reached lazily.
 */

export const fieldWidgetConfigType = defineConfigType({
    info: configTypeInfo("fieldWidget"),
    noun: "fieldWidget", nounCapitalized: "FieldWidget",
    schema: async () => (await import("./FieldWidgetSchema.js")).default,
    runtime: async () => {
        const { default: FieldWidgetService } = await import("./FieldWidgetService.js");
        return {
            reload: () => FieldWidgetService.getInstance().reload(),
            getById: (hid: string) => FieldWidgetService.getInstance().getFieldWidgetById(hid),
        };
    },
    lifecycle: { slot: "fieldWidget" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // A create writes each when it is truthy; an update writes each value sent as it is,
            // an empty configuration included, but deletes the description for a cleared one (null or ""),
            // so a description cleared in the designer leaves the yml.
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "widgetType", reference: true }, { key: "forField", reference: true }, { key: "configuration" },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
