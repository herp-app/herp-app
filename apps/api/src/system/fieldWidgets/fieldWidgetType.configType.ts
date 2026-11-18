import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file FieldWidgetType as a registered configuration type: the keys its `ensureFieldWidgetType`
 * writer persists, its lifecycle slot and its owning service. Linkable, capture position and folder
 * come from its herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a widget type
 * hid from FieldWidgetTypeService and caches it, so outputs carry populated widget types as before.
 * That lookup answers both halves of the service, the code types no yml holds and the configured
 * types apps ship; a reload rebuilds the configured half only. The pending types of an app's
 * validation and the refusal of a document reusing a code hid stay FieldWidgetTypeService's. App
 * deliveries write these documents and no designer saves them, so there is no params builder.
 * Pure: the schema class and FieldWidgetTypeService are reached lazily.
 */

export const fieldWidgetTypeConfigType = defineConfigType({
    info: configTypeInfo("fieldWidgetType"),
    noun: "fieldWidgetType", nounCapitalized: "FieldWidgetType",
    schema: async () => (await import("./FieldWidgetTypeSchema.js")).default,
    runtime: async () => {
        const { default: FieldWidgetTypeService } = await import("./FieldWidgetTypeService.js");
        return {
            reload: () => FieldWidgetTypeService.getInstance().reload(),
            getById: (hid: string) => FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid),
        };
    },
    lifecycle: { slot: "fieldWidgetType" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        // A create writes each unless it is null or ""; an update deletes it then and writes any other value, `false` too.
        keys: [
            "description", "widgetType", "forFieldsOf", "configurationSchema", "exampleConfiguration", "multiple", "systemOnly", "source", "frame",
            "labelPlacement", "ownEmptyState",
        ].map((key) => ({ key, keepEmpty: "nullOrEmptyString", onCreate: "nullOrEmptyString" } as const)),
        // A remove unlinks the whole file, and neither a writer nor the change detection knows `deleted`.
        remove: "unlink", changeKind: "keys",
    },
});
