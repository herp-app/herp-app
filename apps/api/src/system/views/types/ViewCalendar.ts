import type { IViewCalendar as IViewCalendarBase, Hid } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { ISchema } from "../../schemas/ISchema.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { CALENDAR_MODES } from "herp-types";
import { viewBlockSettingsField } from "./viewBlockSettings.js";
import { VIEW_TYPE_BUNDLE as BUNDLE, fieldOfTypes } from "./viewFieldReference.js";

/**
 * @file The calendar view type: the records of the view's entity as entries in a month, week, work
 * week, day and agenda, with drag, resize and create. The time of an entry is a block with exactly
 * one kind, one dateRange field or single date fields. Field references keep their typed hid
 * (Field__dateRange.<hex>), see viewFieldReference.ts. Grid and snap steps are plain numbers, the
 * web rounds them to an allowed step, so a yml can set its own. The title keeps its pills as text
 * (expressions mode "store"), like the default reference label of an entity.
 */

/** A date field for the start or the end of an entry. */
type DateFieldHid = Hid<"Field__date"> | Hid<"Field__dateOnly">;

export interface IViewCalendar extends OverrideKeys<IViewCalendarBase, {
    time:
        | { range: { field: Hid<"Field__dateRange"> }; fields?: never }
        | {
            fields: {
                start: DateFieldHid;
                end?: DateFieldHid;
                defaultDuration?: number;
                allDay?: Hid<"Field__boolean">;
            };
            range?: never;
        };
    display?: Hid<"Display">;
    color?: { token: string; field?: never } | { field: Hid<"Field__enumeration">; token?: never };
    createAction?: Hid<"Menu">;
    editForm?: Hid<"Form">;
    itemActions?: Array<Hid<"Menu">>;
}> {}

const DATE_FIELD_TYPES = ["date", "dateOnly"];

/** The modes as enumeration items: the key is the mode, the label its name in the designer. */
const MODE_ITEMS: Record<string, string> = {
    month: "Month",
    week: "Week",
    workWeek: "Work week",
    day: "Day",
    agenda: "Agenda",
};

function modeField(name: string, label: string, description: string, optional = false): ISchema[string] {
    return {
        optional,
        type: "field",
        bundle: BUNDLE,
        fieldType: "enumeration",
        name,
        label,
        description,
        items: Object.fromEntries(CALENDAR_MODES.map((mode) => [mode, MODE_ITEMS[mode]])),
    } as ISchema[string];
}

function numberField(name: string, label: string, description: string, options: { min?: number; max?: number } = {}): ISchema[string] {
    return { type: "field", bundle: BUNDLE, fieldType: "number", name, label, description, optional: true, options };
}

/** The time of an entry: a block with one kind, one dateRange field or single date fields. */
const timeField: ISchema[string] = {
    type: "field",
    bundle: BUNDLE,
    fieldType: "block",
    name: "time",
    label: "Time",
    description: "Where the time of an entry is. The calendar loads, draws and writes these fields",
    fields: {
        range: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "range",
            label: "Date range field",
            description: "One field with start, end, time zone and all day",
            fields: {
                field: fieldOfTypes("field", "Field", ["dateRange"]),
            },
        },
        fields: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "fields",
            label: "Single fields",
            description: "A start field, and an end field if the entity has one",
            fields: {
                start: fieldOfTypes("start", "Start field", DATE_FIELD_TYPES),
                end: fieldOfTypes("end", "End field", DATE_FIELD_TYPES, {
                    optional: true,
                    description: "A dateOnly end is the last day. Without an end, or with an empty one, an entry has the default duration",
                }),
                // min is 1: FieldNumber does not check a min of 0
                defaultDuration: numberField("defaultDuration", "Default duration", "Minutes of an entry without an end. 60 when empty", { min: 1 }),
                allDay: fieldOfTypes("allDay", "All-day field", ["boolean"], {
                    optional: true,
                    description: "True shows an entry of a date field as all day",
                }),
            },
        },
    },
};

const colorField: ISchema[string] = {
    type: "field",
    bundle: BUNDLE,
    fieldType: "block",
    name: "color",
    label: "Colour",
    description: "The primary colour when empty",
    optional: true,
    fields: {
        token: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "string",
            name: "token",
            label: "Fixed colour",
            description: "An accent name of the theme, e.g. teal, or a colour value",
        },
        field: fieldOfTypes("field", "Colour of the item", ["enumeration"], {
            description: "Every entry takes the colour of its enumeration item",
        }),
    },
};

const calendarSchema: IFieldDocument = {
    type: "field",
    bundle: BUNDLE,
    fieldType: "document",
    name: "calendar",
    label: "Calendar",
    fields: {
        time: timeField,
        title: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "string",
            name: "title",
            label: "Title",
            description: "The text of an entry with pills. The label of the record when empty",
            optional: true,
            // The pills are kept as text and resolved for each record in the web. Without this, an
            // update that does not send the title again would drop it.
            expressions: { mode: "store", allowed: ["context"] },
        },
        display: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "display",
            label: "Display",
            description: "The content of an entry in the week, the day and the agenda",
            reference: { type: "Display" },
            optional: true,
        },
        color: colorField,
        background: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "background",
            label: "Background",
            description: "Records that match the filter lie as a band behind the other entries",
            optional: true,
            fields: {
                filter: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "string",
                    name: "filter",
                    label: "Filter",
                    description: "A JSON filter like the default filter",
                },
            },
        },
        editable: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "boolean",
            name: "editable",
            label: "Editable",
            description: "Off shows the entries read only: no drag, no resize, no create",
            optional: true,
        },
        createAction: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "createAction",
            label: "Create action",
            description: "A menu with a form. A free slot opens it with start and end filled in",
            reference: { type: "Menu" },
            optional: true,
        },
        editForm: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form that edits an entry in the sidebar rail",
            reference: { type: "Form" },
            optional: true,
        },
        itemActions: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Actions for each entry",
            optional: true,
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "reference",
                name: "action",
                label: "Action",
                reference: { type: "Menu" },
            },
        },
        modes: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "modes",
            label: "Modes",
            description: "The modes the switch offers. All when empty",
            optional: true,
            items: modeField("mode", "Mode", "A mode of the calendar"),
        },
        defaultMode: modeField("defaultMode", "Default mode", "The mode it opens with. Week when empty", true),
        firstDayOfWeek: numberField("firstDayOfWeek", "First day of the week", "1 is Monday and 7 is Sunday. Monday when empty", { min: 1, max: 7 }),
        slotMinutes: numberField("slotMinutes", "Grid lines", "Minutes between two lines: 15, 30 or 60. 30 when empty"),
        snapMinutes: numberField("snapMinutes", "Snap", "Minutes a drag snaps to: 5, 10, 15 or 30. 15 when empty"),
        // min 0 is not checked by FieldNumber, an hour below 0 is refused by the max of the end
        dayStartHour: numberField("dayStartHour", "First visible hour", "The hour that is at the top when the calendar opens. 7 when empty", { min: 0, max: 24 }),
        dayEndHour: numberField("dayEndHour", "Last visible hour", "The hours up to this one fill the height when the calendar opens. 19 when empty", { min: 0, max: 24 }),
        hideWeekends: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "boolean",
            name: "hideWeekends",
            label: "Hide weekends",
            description: "Hides Saturday and Sunday in the week and the month",
            optional: true,
        },
        settings: viewBlockSettingsField,
    },
};

export { calendarSchema };
