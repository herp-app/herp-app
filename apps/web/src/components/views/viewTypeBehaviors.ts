import type { IQuery, IView, IViewBlockSettings, ViewSettings, ViewTypeKey } from "herp-types";
import { viewTypeKeyOf } from "herp-types";
import { getKanbanOrderFieldName } from "./kanban/ViewKanbanUtils";
import { fieldKeyOf } from "./viewQueryHelpers";

/**
 * @file The runtime registry of the view types. Every view type has one entry here.
 * The view provider reads from it what is different for a view type. A new view type adds one entry.
 * A view type that loads its records itself sets `ownLoading`.
 * This file must stay free of components, the view provider imports it. The components are in viewTypeComponents.tsx.
 */

export interface IViewTypeBehavior {
    /** The query a view of this type starts with, e.g. a sort. */
    defaultQuery?: (configuration: IView) => IQuery;
    /** The runtime settings a view of this type starts with. */
    defaultSettings?: ViewSettings;
    /** The reference fields the list request should populate. */
    populate?: (configuration: IView) => string[] | undefined;
    /**
     * Load the list again on every update of a record.
     * Without it the list loads again only on create and delete, or when the view has a fixed filter.
     */
    refetchOnUpdate?: boolean;
    /**
     * The view type loads its records itself, like planner and calendar.
     * The view provider then sends no list request and does not show the view as loading.
     * It still merges and resolves the filters and publishes them in viewSendableQueryAtom
     * (filter, q, sort and populate, no paging). The view type reads the query of its main entity
     * from there and does not call useMergedViewFilter for it.
     */
    ownLoading?: boolean;
}

// A kanban is sorted by its weight field.
function kanbanDefaultQuery(configuration: IView): IQuery {
    const orderFieldName = getKanbanOrderFieldName(configuration);
    return orderFieldName ? { sort: { [orderFieldName]: -1 } } : {};
}

/**
 * The reference columns of a table are populated by the list request.
 * So the cells render from the row and do not fetch every referenced record on their own.
 */
function tableReferencePopulate(configuration: IView): string[] | undefined {
    const columns = configuration.viewType?.table?.columns ?? [];
    const paths = columns
        .filter((column) => column.field?.fieldType === "reference")
        .map((column) => fieldKeyOf(configuration.entity, column.field));
    return paths.length > 0 ? paths : undefined;
}

export const VIEW_TYPE_BEHAVIORS: Record<ViewTypeKey, IViewTypeBehavior> = {
    table: {
        defaultSettings: { type: "tableSettings" },
        populate: tableReferencePopulate,
    },
    kanban: {
        defaultQuery: kanbanDefaultQuery,
        defaultSettings: { type: "kanbanSettings", scrollColumnsSeparately: true },
    },
    cardList: {},
    listDetail: {
        // The list shows values of the record, an update can change what an item shows.
        refetchOnUpdate: true,
    },
    planner: {
        // The planner loads its window and backlog itself. It passes refetchOnUpdate to its own arrival.
        ownLoading: true,
    },
    calendar: {
        // The calendar loads its window (and its background entries) itself.
        ownLoading: true,
    },
};

const NO_BEHAVIOR: IViewTypeBehavior = {};

/** Returns the entry of the view type the view has. A view without a view type gets an empty entry. */
export function viewTypeBehaviorOf(configuration: IView): IViewTypeBehavior {
    const key = viewTypeKeyOf(configuration);
    return key ? VIEW_TYPE_BEHAVIORS[key] : NO_BEHAVIOR;
}

/** Returns the block settings of the view type the view has (filter, sorting, pagination, bulk operations). */
export function viewBlockSettingsOf(configuration: IView): IViewBlockSettings {
    const key = viewTypeKeyOf(configuration);
    return (key ? configuration.viewType[key]?.settings : undefined) ?? {};
}
