import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import type { IListBody } from "../configTypes/configurationListMerge.js";

/**
 * @file View as a registered configuration type: the keys its `ensureView` writer persists, its
 * lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a view hid from
 * ViewService and caches it, so outputs carry populated views as before. ViewService keeps its
 * hand-written designer params builders: a create sends only the description and the entity, an
 * update every key (a description it held before and lost in the build as null), and its actions
 * are a list of menu references, which `toParams` would not build alike. The lists inside `viewType`
 * (columns, row actions) and `actions` are configuration lists a delivery merges additively (configurationListMerge). Pure:
 * the schema class and ViewService are reached lazily.
 */

/**
 * The lists inside the type of a view, for the merge of a delivery: they sit under the kind of the
 * view (`table`, `kanban`, …). A column is told apart by its field, an action by its menu. Every
 * other key of the kind (its settings) is a plain key.
 */
const VIEW_TYPE_LISTS: IListBody = { variants: true, lists: { columns: { hid: "field" }, rowActions: "hid", itemActions: "hid" } };

export const viewConfigType = defineConfigType({
    info: configTypeInfo("view"),
    noun: "view", nounCapitalized: "View",
    schema: async () => (await import("./ViewSchema.js")).default,
    runtime: async () => {
        const { default: ViewService } = await import("./ViewService.js");
        return {
            reload: () => ViewService.getInstance().reload(),
            getById: (hid: string) => ViewService.getInstance().getViewById(hid),
        };
    },
    lifecycle: { slot: "view" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // A description cleared in the designer (null or "") deletes the key on an update.
            { key: "description", keepEmpty: "nullOrEmptyString" },
            // The columns and row actions inside the view type and the header actions are lists: a
            // delivery merges its own entries in and keeps the ones of the instance.
            { key: "entity", reference: true }, { key: "viewType", merge: VIEW_TYPE_LISTS }, { key: "actions", merge: "refList" },
            // A filter or sort cleared in the designer (any falsy value) deletes the key on an update.
            { key: "defaultFilter", keepEmpty: "falsy" },
            { key: "defaultSort", keepEmpty: "falsy" },
            // A create writes every value that is not undefined, a limit of 0 included.
            { key: "defaultLimit", onCreate: "defined" },
            // Only a non-empty list is written; an update deletes the key for any other value.
            { key: "predefinedFilters", keepEmpty: "notNonEmptyArray", onCreate: "notNonEmptyArray" },
            // An update writes it when a migration sends it; a create never does, as for every soft-deleted type.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
