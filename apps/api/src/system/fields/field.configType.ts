import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Field as a registered configuration type: a prefix family. Every document carries its field
 * type in its hid (`Field__string.<hex>`) and is validated by that field type's schema, so the type has
 * no schema of its own and a bare `Field.<hex>` stays an unknown prefix. Filed as
 * `<bundle>/fields/<name>.field.yml`. The generic writer does not fit it: a standalone field is found
 * by its hid and refused when another one has its name, one named with an entity is docked there, and
 * every param outside FIELD_EXCLUDE_KEYS passes through into the yml, so there is no list of keys to
 * state. The key `feature` does not pass through: the writers set or delete it by the one rule
 * every writer follows (keyRules), and a new field of a feature is filed as
 * `<bundle>/features/<feature name>/fields/<name>.field.yml`. All three operations are hooks into
 * fieldMigrationOperations next to this file, which stays their implementation. Linkable, capture and folder come from its herp-types CONFIG_TYPES row: linkable
 * true; `"special"` — a capture emits it by steps of its own, the field documents, then their docks.
 * The Resolver reads a member's document through the runtime below, and keeps its `Field__` schema
 * branch, which reads a member's schema from FieldService. `ensureFieldInEntity`, `addField`, `renameField`, `changeFieldType` and
 * `setDefault` stay instructions of ConfigMigrationAdapter, the data side of `ensureField` and
 * `removeField` stays MongoMigrationAdapter's methods, and the retry detector of `removeField` stays in
 * the adapter's table. Pure: FieldService and the writers, which import SystemConfigurationService, are
 * reached lazily.
 */

const operations = () => import("./fieldMigrationOperations.js");

export const fieldConfigType = defineConfigType({
    info: configTypeInfo("field"),
    prefixFamily: true,
    noun: "field", nounCapitalized: "Field",
    runtime: async () => {
        const { default: FieldService } = await import("./FieldService.js");
        return {
            reload: () => FieldService.getInstance().reload(),
            getById: (hid: string) => FieldService.getInstance().getFieldById(hid),
        };
    },
    lifecycle: { slot: "field" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["_hid", "type"],
        keys: [],
        remove: "unlink", changeKind: "keys",
        hooks: {
            ensure: async (ctx, params) => (await operations()).ensureField(ctx, params),
            remove: async (ctx, params) => (await operations()).removeField(ctx, params),
            changeKind: async (ctx, params) => (await operations()).fieldChangeKind(ctx, params),
        },
    },
});
