import type { ISchema } from "herp-types";
import {
    CALENDAR_DEFAULT_DAY_END_HOUR,
    CALENDAR_DEFAULT_DAY_START_HOUR,
    CALENDAR_DEFAULT_DURATION_MINUTES,
    CALENDAR_DEFAULT_SLOT_MINUTES,
    CALENDAR_DEFAULT_SNAP_MINUTES,
    CALENDAR_MODES,
    CALENDAR_SLOT_MINUTES,
    CALENDAR_SNAP_MINUTES,
    type CalendarMode,
} from "herp-types";
import { editorFieldBuilders, entityFieldFilter, VIEW_ENTITY_FILTER, WEEKDAY_ITEMS } from "./viewEditorSchema";

/**
 * @file The hard coded form schema of the calendar editor in the view designer. The form edits
 * viewType.calendar, all keys but the item actions (the menu part of the sidebar edits them) and
 * the settings (the display options). Its values hold the hid of the view entity under `entity`.
 * The time and the colour are blocks with one kind each, like in the api. Every field picker offers
 * only the fields of the view entity with the right types, the display and the edit form only the
 * ones of the view entity. The background filter is built against the view entity. The grid and
 * snap steps offer the allowed minutes (decision 3a). A yml may set other minutes, the mapping keeps
 * them (calendarFormValues.ts). The title is a text with pills of the record, the editor adds the
 * pill picker (CalendarSidebar.tsx). The menu list can not be filtered by "opens a form", so the
 * create action says it in its description (decision 9c).
 */

const { field, fieldReference } = editorFieldBuilders("calendarSettings");

/** The field types of a start or an end field. */
const DATE_FIELD_TYPES = ["date", "dateOnly"];

/** The colour picker of a string field (FieldStringColor): the colours of the theme and a free value. */
const COLOR_WIDGET = "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003";

const MODE_LABELS: Record<CalendarMode, string> = {
    month: "Month",
    week: "Week",
    workWeek: "Work week",
    day: "Day",
    agenda: "Agenda",
};

/** The modes as enumeration items, in the order of the switch. */
const MODE_ITEMS: Record<string, string> = Object.fromEntries(CALENDAR_MODES.map((mode) => [mode, MODE_LABELS[mode]]));

/** Minutes as enumeration items. The key is the number the yml holds. */
function minuteItems(minutes: ReadonlyArray<number>): Record<string, string> {
    return Object.fromEntries(minutes.map((minute) => [String(minute), `${minute} minutes`]));
}

/** The time of an entry: one dateRange field or single date fields. */
const timeField = field("time", "time", "block", "Time", {
    optional: false,
    description: "Where the time of an entry is. The calendar loads, draws and writes these fields",
    fields: {
        range: field("time.range", "range", "document", "Date range field", {
            optional: false,
            description: "One field with start, end, time zone and all day",
            fields: {
                field: fieldReference("time.range.field", "field", "Field", "Field__dateRange",
                    entityFieldFilter("/entity", ["dateRange"]), {
                        optional: false,
                        description: "A date range field of the entity",
                    }),
            },
        }),
        fields: field("time.fields", "fields", "document", "Single fields", {
            optional: false,
            description: "A start field, and an end field if the entity has one",
            fields: {
                start: fieldReference("time.fields.start", "start", "Start field", "Field__date",
                    entityFieldFilter("/entity", DATE_FIELD_TYPES), {
                        optional: false,
                        description: "A date or dateOnly field of the entity",
                    }),
                end: fieldReference("time.fields.end", "end", "End field", "Field__date",
                    entityFieldFilter("/entity", DATE_FIELD_TYPES), {
                        description: "A dateOnly end is the last day. Without an end, or with an empty one, an entry has the default duration",
                    }),
                defaultDuration: field("time.fields.defaultDuration", "defaultDuration", "number", "Default duration", {
                    description: `Minutes of an entry without an end. ${CALENDAR_DEFAULT_DURATION_MINUTES} when empty`,
                    options: { min: 1 },
                }),
                // decision 5b: the day of an all-day date field is the day in the zone of the viewer
                allDay: fieldReference("time.fields.allDay", "allDay", "All-day field", "Field__boolean",
                    entityFieldFilter("/entity", ["boolean"]), {
                        description: "True shows an entry of a date field as all day, on its day in the time zone of the viewer. For the same day everywhere use a dateOnly field or a date range field",
                    }),
            },
        }),
    },
});

/** The colour of the entries: a fixed colour or the colour of an enumeration item. */
const colorField = field("color", "color", "block", "Colour", {
    description: "The primary colour when empty",
    fields: {
        token: field("color.token", "token", "string", "Fixed colour", {
            optional: false,
            description: "A colour of the theme or a colour value",
            options: { format: "color" },
            defaultInputWidget: { widgetType: COLOR_WIDGET },
        }),
        field: fieldReference("color.field", "field", "Colour of the item", "Field__enumeration",
            entityFieldFilter("/entity", ["enumeration"]), {
                optional: false,
                description: "Every entry takes the colour of its enumeration item",
            }),
    },
});

export const CALENDAR_FORM_SCHEMA: ISchema = {
    entity: field("entity", "entity", "reference", "Entity", {
        description: "The entity of the view. The fields below are fields of it",
        reference: { type: "Entity" },
        options: { disabled: true },
    }),
    time: timeField,
    title: field("title", "title", "string", "Title", {
        description: "The text of an entry with pills of the record. The label of the record when empty",
    }),
    display: field("display", "display", "reference", "Display", {
        description: "The content of an entry in the week, the day and the agenda. The month and short entries show the title",
        reference: { type: "Display", filter: VIEW_ENTITY_FILTER },
    }),
    color: colorField,
    background: field("background", "background", "document", "Background", {
        description: "Records that match the filter lie as a band behind the other entries",
        fields: {
            filter: field("background.filter", "filter", "filter", "Filter", {
                description: "For example the shifts or a clocked work block",
                filterSchema: "{{context(formValues:/entity)}}",
                allowDataInput: true,
            }),
        },
    }),
    editable: field("editable", "editable", "boolean", "Editable", {
        description: "Off shows the entries read only: no drag, no resize, no create",
    }),
    // decision 9c: only a menu that opens a form can create. The menu list has no filter for that.
    createAction: field("createAction", "createAction", "reference", "Create action", {
        description: "A menu that opens a form of this entity. A click on a free slot opens the form in the sidebar with start and end filled in",
        reference: { type: "Menu" },
    }),
    editForm: field("editForm", "editForm", "reference", "Edit form", {
        description: "The form that edits an entry in the sidebar rail",
        reference: { type: "Form", filter: VIEW_ENTITY_FILTER },
    }),
    modes: field("modes", "modes", "multiple", "Modes", {
        description: "The modes the switch offers. All when empty",
        items: field("modes.item", "mode", "enumeration", "Mode", { optional: false, items: MODE_ITEMS }),
    }),
    defaultMode: field("defaultMode", "defaultMode", "enumeration", "Default mode", {
        description: "The mode it opens with. Week when empty",
        items: MODE_ITEMS,
    }),
    firstDayOfWeek: field("firstDayOfWeek", "firstDayOfWeek", "enumeration", "First day of the week", {
        description: "Monday when empty",
        items: WEEKDAY_ITEMS,
    }),
    slotMinutes: field("slotMinutes", "slotMinutes", "enumeration", "Grid lines", {
        description: `Minutes between two lines. ${CALENDAR_DEFAULT_SLOT_MINUTES} when empty. Other minutes from the yml stay until you pick a value`,
        items: minuteItems(CALENDAR_SLOT_MINUTES),
    }),
    snapMinutes: field("snapMinutes", "snapMinutes", "enumeration", "Snap", {
        description: `Minutes a drag snaps to. ${CALENDAR_DEFAULT_SNAP_MINUTES} when empty. Other minutes from the yml stay until you pick a value`,
        items: minuteItems(CALENDAR_SNAP_MINUTES),
    }),
    dayStartHour: field("dayStartHour", "dayStartHour", "number", "First visible hour", {
        description: `The hour that is at the top when the calendar opens. ${CALENDAR_DEFAULT_DAY_START_HOUR} when empty`,
        options: { min: 0, max: 24 },
    }),
    dayEndHour: field("dayEndHour", "dayEndHour", "number", "Last visible hour", {
        description: `The hours up to this one fill the height when the calendar opens. ${CALENDAR_DEFAULT_DAY_END_HOUR} when empty`,
        options: { min: 0, max: 24 },
    }),
    hideWeekends: field("hideWeekends", "hideWeekends", "boolean", "Hide weekends", {
        description: "Hides Saturday and Sunday in the week and the month",
    }),
};
