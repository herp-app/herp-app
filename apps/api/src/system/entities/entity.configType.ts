import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import type { IListBody } from "../configTypes/configurationListMerge.js";

/**
 * @file Entity as a registered configuration type: found by its name within its bundle and filed as
 * `<bundle>/entities/<name>.entity.yml`. The generic writer does not fit it: an ensure creates a
 * missing bundle on its way, a cleared value deletes its key while a cleared label stays and `false`
 * stays a value of the three flags, and a remove of an absent entity is no error, so a retried
 * migration finds its end state reached. So all three operations are hooks into
 * entityMigrationOperations next to this file, which stays their implementation, and the key rules
 * below only state what they persist (its ENTITY_KEYS without the label), the description's also that
 * a cleared one goes, which EntityResolver hands on past its build (`ConfigTypeRegistry.clearedValues`).
 * `fields` is deliberately no key: `ensureField` and `ensureFieldInEntity` rebuild that map
 * additively, nothing writes it whole. `feature` is no key rule either: the writers set or delete
 * it by the one rule every writer follows (keyRules), and a new entity of a feature is filed as
 * `<bundle>/features/<feature name>/entities/<name>.entity.yml`. The search fields (`search.fields`) are a configuration list
 * a delivery merges additively (configurationListMerge); the entity describes that list here and
 * its writer reads the description from the key rules.
 * Linkable, capture and folder come from its herp-types CONFIG_TYPES row: linkable true; `"special"` —
 * a capture emits it by steps of its own, the entity, then its fields, then their docks. `createEntity`
 * and `renameEntity` stay instructions of ConfigMigrationAdapter, the data side of a remove stays
 * MongoMigrationAdapter's method, and the retry detector of `removeEntity` stays in the adapter's
 * table. Pure: the schema class, EntityService and the writers are reached lazily.
 */

const operations = () => import("./entityMigrationOperations.js");

/**
 * The lists inside the search of an entity, for the merge of a delivery: its search fields, told
 * apart by their path. `enabled` is a plain key.
 */
const ENTITY_SEARCH_LISTS: IListBody = { lists: { fields: { text: "path" } } };

export const entityConfigType = defineConfigType({
    info: configTypeInfo("entity"),
    noun: "entity", nounCapitalized: "Entity",
    schema: async () => (await import("./EntitySchema.js")).default,
    runtime: async () => {
        const { default: EntityService } = await import("./EntityService.js");
        return {
            reload: () => EntityService.getInstance().reload(),
            getById: (hid: string) => EntityService.getInstance().getEntityById(hid),
        };
    },
    lifecycle: { slot: "entity" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["bundle", "name", "type"],
        keys: [
            // ensureEntity deletes the description for a cleared one (null or "") on an update, as it does every cleared value.
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "disableTenantScope" }, { key: "disableVersionSnapshot" }, { key: "disableVersion" },
            { key: "versionSquashWindowMinutes" }, { key: "defaultMenu" }, { key: "defaultDisplay" }, { key: "defaultReferenceLabel" }, { key: "search", merge: ENTITY_SEARCH_LISTS },
        ],
        remove: "unlink", changeKind: "keys",
        hooks: {
            ensure: async (ctx, params) => (await operations()).ensureEntity(ctx, params),
            remove: async (ctx, params) => (await operations()).removeEntity(ctx, params),
            changeKind: async (ctx, params) => (await operations()).entityChangeKind(ctx, params),
        },
    },
});
