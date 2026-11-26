import type { IDisplay } from "./IDisplay.js";
import type { IEntity } from "./IEntity.js";
import type { IField, IFieldWidget } from "./IFields.js";
import type { IFilter, IQuery } from "./IFilter.js";
import type { IForm } from "./IForm.js";
import type { IMenu } from "./IMenu.js";
import type { IFieldBoolean } from "./fields/IFieldBoolean.js";
import type { IFieldDate } from "./fields/IFieldDate.js";
import type { IFieldDateOnly } from "./fields/IFieldDateOnly.js";
import type { IFieldEnumeration } from "./fields/IFieldEnumeration.js";
import type { IFieldNumber } from "./fields/IFieldNumber.js";
import type { IFieldReference } from "./fields/IFieldReference.js";
import type { IFieldString } from "./fields/IFieldString.js";
import type { IValues } from "./general.js";

/**
 * @file View configuration wire types: the view types (table, kanban, card list, list + detail,
 * planner) with their block settings, default query, predefined filters and the runtime view state.
 * IViewTypeConfigs is the map of all view types. Api and web build their registries on it.
 */

/**
 * Type-agnostic block settings carried on every viewType variant.
 * The runtime view shell honours each flag — `disableFilter` hides the
 * filter bar, `disableSorting` hides per-column sort affordances,
 * `disablePagination` hides the pager.
 *
 * v1 is just these three booleans. Type-specific extensions (e.g.
 * `groupBy` for table, `predefinedFilter` for any) land alongside as
 * additive optional keys — existing ymls round-trip clean.
 */
export interface IViewBlockSettings {
    disableFilter?: boolean;
    disableSorting?: boolean;
    disablePagination?: boolean;
    /** Hides the "Select multiple" toggle — and with it the multi selection
     *  and the bulk-operations dropdown. A host-injected picker selection is
     *  unaffected. */
    disableBulkOperations?: boolean;
}

/**
 * Table-specific block settings. Adds `hideHeader` (hide the column-title row) —
 * a header row only exists in tables, so it must not live on the shared block
 * settings used by kanban / other variants.
 */
export interface IViewTableBlockSettings extends IViewBlockSettings {
    hideHeader?: boolean;
}

export interface IViewTable {
    columns: Array<{
        field: IField;
        sortable?: boolean;
        /** Per-column display-widget override. Stored as a FieldWidget
         *  hid; populated to the widget object by the view resolver
         *  (same lifecycle as `IField.defaultDisplayWidget`). When unset
         *  the cell falls back to the field's default display widget. */
        widget?: IFieldWidget | string;
    }>;
    rowActions?: Array<IMenu>;
    settings?: IViewTableBlockSettings;
}

export interface IViewTableSettings {
    type: "tableSettings";
}

export interface IViewKanban {
    columns: IFieldEnumeration;
    weight: IFieldNumber;
    cardDisplay: IDisplay;
    itemActions?: Array<IMenu>;
    editForm?: IForm;
    settings?: IViewBlockSettings;
}

export interface IViewKanbanSettings {
    type: "kanbanSettings";
    scrollColumnsSeparately: boolean;
}

/**
 * A flat, paginated grid of Display-rendered cards. Unlike kanban it does
 * NOT group items into columns — every item renders identically through the
 * bound `display`, laid out in a fixed `columnsCount`-wide CSS grid. Filter,
 * sort, pagination and total count reuse the shared view shell (like table /
 * kanban). `columnsCount` is a fixed designer/config value (no runtime
 * override), so cardList carries no runtime settings type of its own.
 */
export interface IViewCardList {
    /** Display rendered inside each card. Stored as a Display hid; populated
     *  to the Display object by the view resolver (like kanban.cardDisplay). */
    display: IDisplay;
    /** Fixed number of grid columns (>= 1), set in the designer. */
    columnsCount: number;
    itemActions?: Array<IMenu>;
    settings?: IViewBlockSettings;
}

/**
 * A list next to the record it opens: every item renders through `display` (one column, newest
 * first by the view's `defaultSort`), and a click opens the record in a pane beside the list — the
 * list stays. The pane shows what `detailAction` opens (a menu whose action is a display or an edit
 * form), else the entity's default display. The open record is part of the view's URL
 * (`<view path>/<hid>`), so a link restores list and record.
 */
export interface IViewListDetail {
    /** Display rendered for each list item. Stored as a Display hid; populated by the view resolver.
     *  Absent while the designer has not picked one — the list then asks for it. */
    display?: IDisplay;
    /** Menu whose `display` or `edit` action opens the selected record in the pane. Stored as a Menu
     *  hid. Without one the pane shows the entity's default display. */
    detailAction?: IMenu;
    itemActions?: Array<IMenu>;
    settings?: IViewBlockSettings;
}

/** The planner shows this many weeks when the view sets no number. */
export const PLANNER_DEFAULT_WEEKS = 4;
/** The planner shows at most this many weeks. A longer window would load too much. */
export const PLANNER_MAX_WEEKS = 52;
/** The first day of a planner week when the view sets none. ISO numbers, 1 is Monday. */
export const PLANNER_DEFAULT_FIRST_DAY_OF_WEEK = 1;

/** A day of the week as an ISO number. 1 is Monday, 7 is Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** A date field the planner can put records on a day with. */
export type IViewPlannerDateField = IFieldDateOnly | IFieldDate;

/** The same limit on every day. */
export interface IViewPlannerLimitValue {
    value: number;
    fromEntity?: never;
}

/**
 * The limit of a day comes from records of another entity. Every record names its day in
 * `dateField` and its limit in `valueField`. Several records on one day are summed.
 */
export interface IViewPlannerLimitFromEntity {
    fromEntity: {
        entity: IEntity;
        dateField: IViewPlannerDateField;
        valueField: IFieldNumber;
        /** JSON filter on the limit entity. Its values can hold expressions, e.g. a pot. */
        filter?: string;
    };
    value?: never;
}

/** The limit of a capacity. It is a block with exactly one of the two kinds. */
export type IViewPlannerLimit = IViewPlannerLimitValue | IViewPlannerLimitFromEntity;

/** One pot of a planner day, e.g. people or machine. Its sum shows as a bar against the limit. */
export interface IViewPlannerCapacity {
    /** Tells the capacities apart, also when a delivery merges them. */
    key: string;
    label: string;
    /** This number field is summed for every day. */
    sumField: IFieldNumber;
    /** Without a limit the day shows only the sum. */
    limit?: IViewPlannerLimit;
}

/** The days the planner shows. */
export interface IViewPlannerRange {
    /** Number of weeks, PLANNER_DEFAULT_WEEKS when unset, at most PLANNER_MAX_WEEKS. */
    weeks?: number;
    /** Hides Saturday and Sunday. */
    hideWeekends?: boolean;
    /** The first day of a week, PLANNER_DEFAULT_FIRST_DAY_OF_WEEK (Monday) when unset. */
    firstDayOfWeek?: IsoWeekday;
}

/** The column of records without a day. */
export interface IViewPlannerBacklog {
    /** The backlog is shown unless this is false. */
    enabled?: boolean;
    /** Sort of the backlog as a JSON IListSort. Without it the backlog is sorted by the rank. */
    sort?: string;
}

/**
 * Records are dragged onto days, in an order inside the day, with a sum per day against a limit.
 * A record without a day sits in the backlog.
 */
export interface IViewPlanner {
    /** The day of a record. An optional dateOnly (recommended) or date field, empty means backlog. */
    dateField: IViewPlannerDateField;
    /** The order inside a day, ascending. A number field with fractional ranks (rankBetween). */
    rankField: IFieldNumber;
    /** Set to true by a manual drop, so a planning workflow keeps the record where it is. */
    pinField?: IFieldBoolean;
    /** Records of a day with the same value are shown as a group. */
    groupField?: IFieldString | IFieldEnumeration | IFieldReference;
    /** The display of a card. */
    cardDisplay: IDisplay;
    capacities?: Array<IViewPlannerCapacity>;
    range?: IViewPlannerRange;
    backlog?: IViewPlannerBacklog;
    itemActions?: Array<IMenu>;
    /** The form of a card in the sidebar rail, like kanban.editForm. */
    editForm?: IForm;
    settings?: IViewBlockSettings;
}

/**
 * All view types with their configuration. A new view type gets one line here
 * and one in VIEW_TYPE_KEY_MAP.
 */
export interface IViewTypeConfigs {
    table: IViewTable;
    kanban: IViewKanban;
    cardList: IViewCardList;
    listDetail: IViewListDetail;
    planner: IViewPlanner;
}

export type ViewTypeKey = keyof IViewTypeConfigs;

// The record makes sure that no view type is missing in the list.
const VIEW_TYPE_KEY_MAP: Record<ViewTypeKey, true> = {
    table: true,
    kanban: true,
    cardList: true,
    listDetail: true,
    planner: true,
};

/** The keys of all view types. */
export const VIEW_TYPE_KEYS = Object.keys(VIEW_TYPE_KEY_MAP) as ReadonlyArray<ViewTypeKey>;

/**
 * Returns the view type a view is configured with.
 * A new view has no view type yet, then it returns undefined.
 * A view should have only one view type. When it has more, the first one in the object wins.
 */
export function viewTypeKeyOf(view: { viewType?: Partial<Record<ViewTypeKey, unknown>> } | undefined): ViewTypeKey | undefined {
    const viewType = view?.viewType;
    if (!viewType) return undefined;
    return (Object.keys(viewType) as Array<ViewTypeKey>).find((key) => VIEW_TYPE_KEY_MAP[key] === true && !!viewType[key]);
}

export interface IView extends IValues {
    type: "view";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    viewType: Partial<IViewTypeConfigs>;
    entity: IEntity;
    actions?: Array<IMenu>;
    filterSchema?: IFilter;
    /** Always-appended base filter for this view, applied in every render path.
     *  JSON-serialized IFilter whose values may contain herp-expressions
     *  resolved against the surrounding context. ANDed with the user's live
     *  filter at fetch time and not user-clearable. */
    defaultFilter?: string;
    /** Default sort, JSON-serialized IListSort (e.g. `{"createdAt":-1}`). Seeds
     *  the initial query; enforced as the fixed sort when column sorting is
     *  disabled. */
    defaultSort?: string;
    /** Default page size / load count. Seeds the initial query; used as the
     *  load limit when pagination is disabled. */
    defaultLimit?: number;
    /** Author-defined, reusable filters offered in the filter bar's saved-filter
     *  menu (not user-deletable). Each `filter` is a JSON-serialized IFilter
     *  whose values may carry herp-expressions (e.g. `createdBy $eq
     *  {{context(currentUser:/currentUser)}}`), resolved at fetch time. */
    predefinedFilters?: Array<ISavedViewFilter>;
}

/** A labeled, reusable view filter — used both for author-defined
 *  `predefinedFilters` (on the view config) and user-saved filters (in
 *  localStorage). `filter` is a JSON-serialized IFilter (may carry
 *  herp-expressions). */
export interface ISavedViewFilter {
    label: string;
    filter: string;
}

export interface IViewSettings {
    
}

/** A view with one known view type. */
export interface IViewType<T extends ViewTypeKey> extends IView {
    viewType: Pick<IViewTypeConfigs, T>;
}

/** The runtime settings of the view types that have some. */
export interface IViewTypeSettings {
    table: IViewTableSettings;
    kanban: IViewKanbanSettings;
}

export type ViewSettings = IViewTypeSettings[keyof IViewTypeSettings] | {};

export type ViewLocalSave = {query: IQuery, settings?: ViewSettings, userFilters?: Array<ISavedViewFilter>, activeFilterLabel?: string};

export interface IViewState {
    data?: {
        data: Array<IValues>;
        length: number;
    };
    dataFetching: boolean;
    configuration: IView;
    settings:  ViewSettings;
    query: IQuery;
    selected: Array<string>;
    refetch: (query: IQuery) => void;
}

export interface IViewProps {
    onSelect?: (id: Array<string>) => void;
    disableActions?: boolean;
}

/**
 * Selection contract of a view instance — the constraints only. A view is in
 * selection mode whenever it carries options; single mode is simply `max: 1`
 * (rendered with radio icons), anything else is a multi selection.
 *
 * Injected by a host (a reference picker hands over its field's
 * `options.min/max`) or started at runtime by the user through the
 * "Select multiple" toggle in the view's filter bar.
 */
export interface ISelectionOptions {
    /** Minimum entries before a host may apply the selection (picker Apply,
     *  bulk dropdown). */
    min?: number;
    /** Maximum entries; further controls are disabled once reached. `1`
     *  means single selection. */
    max?: number;
}

/**
 * The live selection state of a view. `host` marks a selection the embedding
 * host injected (reference picker) — it cannot be closed from inside the view
 * and offers no bulk operations; a user-started selection can.
 */
export interface ISelectionState {
    options: ISelectionOptions;
    host: boolean;
}