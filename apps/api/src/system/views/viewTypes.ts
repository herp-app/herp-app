import type { ViewTypeKey } from "herp-types";
import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { EntryIdentity, IListBody } from "../configTypes/configurationListMerge.js";
import { tableSchema, type IViewTable } from "./types/ViewTable.js";
import { kanbanSchema, type IViewKanban } from "./types/ViewKanban.js";
import { cardListSchema, type IViewCardList } from "./types/ViewCardList.js";
import { listDetailSchema, type IViewListDetail } from "./types/ViewListDetail.js";
import { plannerSchema, type IViewPlanner } from "./types/ViewPlanner.js";
import { calendarSchema, type IViewCalendar } from "./types/ViewCalendar.js";

/**
 * @file The registry of view types on the api side. Every view type has one entry here.
 * The view schema and the view config type are built from it. A new view type needs a file
 * in ./types and one line in IViewTypeConfigs and in VIEW_TYPES.
 * This file only holds plain data. It must not import services, the view config type loads it early.
 */

/** The configuration of every view type as the api stores it, with hids for references. */
export interface IViewTypeConfigs {
    table: IViewTable;
    kanban: IViewKanban;
    cardList: IViewCardList;
    listDetail: IViewListDetail;
    planner: IViewPlanner;
    calendar: IViewCalendar;
}

export interface IViewTypeDefinition {
    /** The schema of the view type block. Its name is the key of the view type. */
    schema: IFieldDocument;
    /**
     * The lists inside the block. A delivery merges them entry by entry.
     * The value tells how two entries are told apart.
     */
    lists?: Readonly<Record<string, EntryIdentity>>;
}

type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type MustBeTrue<T extends true> = T;
/** This line does not compile when IViewTypeConfigs above and herp-types have different view types. */
export type ViewTypeKeysMatch = MustBeTrue<SameKeys<ViewTypeKey, keyof IViewTypeConfigs>>;

// The record makes sure that every view type of herp-types has an entry.
export const VIEW_TYPES: Record<ViewTypeKey, IViewTypeDefinition> = {
    table: {
        schema: tableSchema,
        lists: { columns: { hid: "field" }, rowActions: "hid" },
    },
    kanban: {
        schema: kanbanSchema,
        lists: { itemActions: "hid" },
    },
    cardList: {
        schema: cardListSchema,
        lists: { itemActions: "hid" },
    },
    listDetail: {
        schema: listDetailSchema,
        lists: { itemActions: "hid" },
    },
    planner: {
        schema: plannerSchema,
        // A capacity has no hid, its key tells it apart.
        lists: { itemActions: "hid", capacities: { text: "key" } },
    },
    calendar: {
        schema: calendarSchema,
        // modes is a list of plain keys, a delivery replaces it as a whole
        lists: { itemActions: "hid" },
    },
};

/** Returns the schema of every view type by its key. The view schema uses it for its block. */
export function viewTypeSchemas(): Record<ViewTypeKey, IFieldDocument> {
    const schemas = {} as Record<ViewTypeKey, IFieldDocument>;
    for (const [key, definition] of Object.entries(VIEW_TYPES) as Array<[ViewTypeKey, IViewTypeDefinition]>) {
        schemas[key] = definition.schema;
    }
    return schemas;
}

/**
 * Returns the lists of all view types in one body for the merge of a delivery.
 * The merge knows only one map for all view types. So a list key must mean the same in every view type.
 */
export function viewTypeLists(viewTypes: Record<string, IViewTypeDefinition> = VIEW_TYPES): IListBody {
    const lists: Record<string, EntryIdentity> = {};
    for (const [key, definition] of Object.entries(viewTypes)) {
        for (const [listKey, identity] of Object.entries(definition.lists ?? {})) {
            if (lists[listKey] !== undefined && JSON.stringify(lists[listKey]) !== JSON.stringify(identity)) {
                throw new Error(`View type "${key}" uses the list "${listKey}" in another way than a view type before`);
            }
            lists[listKey] = identity;
        }
    }
    return { variants: true, lists };
}
