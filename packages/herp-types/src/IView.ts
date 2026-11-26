import type { IDisplay } from "./IDisplay.js";
import type { IEntity } from "./IEntity.js";
import type { IField, IFieldWidget } from "./IFields.js";
import type { IFilter, IQuery } from "./IFilter.js";
import type { IForm } from "./IForm.js";
import type { IMenu } from "./IMenu.js";
import type { IFieldBoolean } from "./fields/IFieldBoolean.js";
import type { IFieldDate } from "./fields/IFieldDate.js";
import type { IFieldDateOnly } from "./fields/IFieldDateOnly.js";
import type { IFieldDateRange } from "./fields/IFieldDateRange.js";
import type { IFieldEnumeration } from "./fields/IFieldEnumeration.js";
import type { IFieldNumber } from "./fields/IFieldNumber.js";
import type { IFieldReference } from "./fields/IFieldReference.js";
import type { IFieldString } from "./fields/IFieldString.js";
import type { IValues } from "./general.js";

/**
 * @file View configuration wire types: the view types (table, kanban, card list, list + detail,
 * planner, calendar) with their block settings, default query, predefined filters and the runtime view state.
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

/** The modes a calendar can show, in the order of its mode switch. */
export const CALENDAR_MODES = ["month", "week", "workWeek", "day", "agenda"] as const;
export type CalendarMode = typeof CALENDAR_MODES[number];
/** The mode a calendar opens with when the view sets none. */
export const CALENDAR_DEFAULT_MODE: CalendarMode = "week";
/** The allowed minutes between two grid lines. The first is not the default, see CALENDAR_DEFAULT_SLOT_MINUTES. */
export const CALENDAR_SLOT_MINUTES = [15, 30, 60] as const;
export const CALENDAR_DEFAULT_SLOT_MINUTES = 30;
/** The allowed minutes a drag snaps to. */
export const CALENDAR_SNAP_MINUTES = [5, 10, 15, 30] as const;
export const CALENDAR_DEFAULT_SNAP_MINUTES = 15;
/** The hours that fill the height of the grid when the calendar opens. The rest of the day scrolls. */
export const CALENDAR_DEFAULT_DAY_START_HOUR = 7;
export const CALENDAR_DEFAULT_DAY_END_HOUR = 19;
/** The length of an entry that has no end field or an empty end. */
export const CALENDAR_DEFAULT_DURATION_MINUTES = 60;

/** A date field that holds the start or the end of a calendar entry. */
export type IViewCalendarDateField = IFieldDate | IFieldDateOnly;

/** The time of an entry comes from one dateRange field (start, end, zone, all day in one value). */
export interface IViewCalendarTimeRange {
    range: { field: IFieldDateRange };
    fields?: never;
}

/** The time of an entry comes from single fields. */
export interface IViewCalendarTimeFields {
    fields: {
        start: IViewCalendarDateField;
        /** Without an end, or with an empty end, an entry is `defaultDuration` long. A dateOnly end is the last day. */
        end?: IViewCalendarDateField;
        /** Minutes, CALENDAR_DEFAULT_DURATION_MINUTES when unset. A dateOnly start is always whole days. */
        defaultDuration?: number;
        /** True marks an entry of a date field as all day. */
        allDay?: IFieldBoolean;
    };
    range?: never;
}

/** The time of a calendar entry. It is a block with exactly one of the two kinds. */
export type IViewCalendarTime = IViewCalendarTimeRange | IViewCalendarTimeFields;

/** The colour of all entries: an accent key of the theme or a colour value. */
export interface IViewCalendarColorToken {
    token: string;
    field?: never;
}

/** The colour of an entry is the colour of its enumeration item. */
export interface IViewCalendarColorField {
    field: IFieldEnumeration;
    token?: never;
}

export type IViewCalendarColor = IViewCalendarColorToken | IViewCalendarColorField;

/**
 * A calendar of the records of the view's entity: month, week, work week, day and agenda, with
 * entries that can be moved, resized and created. Several entities in one calendar come later with
 * a data group as the view's entity (plan E25).
 */
export interface IViewCalendar {
    /** Where the time of an entry is: the calendar loads, draws and writes these fields. */
    time: IViewCalendarTime;
    /**
     * The text of an entry as a template with pills, e.g. `{{context(referencedContent:/title)}}`,
     * resolved against the record. Without it an entry shows the label (`_label`) of its record.
     */
    title?: string;
    /** The content of an entry in the week, day and agenda. The month and short entries show the title. */
    display?: IDisplay;
    color?: IViewCalendarColor;
    /**
     * Records that match this JSON filter are drawn as a band behind the other entries, e.g. a
     * clocked time block or a shift. Its values can hold expressions like the default filter.
     */
    background?: { filter: string };
    /** False shows the entries read only: no drag, no resize, no create. */
    editable?: boolean;
    /** A menu with a form. A click on a free slot opens it with start and end filled in. */
    createAction?: IMenu;
    /** The form of an entry in the sidebar rail, like kanban.editForm. */
    editForm?: IForm;
    itemActions?: Array<IMenu>;
    /** The modes the switch offers, all when unset. */
    modes?: Array<CalendarMode>;
    /** The mode it opens with. When it is not one of `modes`, the first of them. */
    defaultMode?: CalendarMode;
    /** The first day of a week, Monday when unset. */
    firstDayOfWeek?: IsoWeekday;
    /** Minutes between two grid lines, any whole number from 1; the designer offers CALENDAR_SLOT_MINUTES. */
    slotMinutes?: number;
    /** Minutes a drag snaps to, any whole number from 1; the designer offers CALENDAR_SNAP_MINUTES. */
    snapMinutes?: number;
    /** The hours 0 to 24 that fill the height of the grid when it opens. */
    dayStartHour?: number;
    dayEndHour?: number;
    /** Hides Saturday and Sunday in the week and the month. */
    hideWeekends?: boolean;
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
    calendar: IViewCalendar;
}

export type ViewTypeKey = keyof IViewTypeConfigs;

// The record makes sure that no view type is missing in the list.
const VIEW_TYPE_KEY_MAP: Record<ViewTypeKey, true> = {
    table: true,
    kanban: true,
    cardList: true,
    listDetail: true,
    planner: true,
    calendar: true,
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