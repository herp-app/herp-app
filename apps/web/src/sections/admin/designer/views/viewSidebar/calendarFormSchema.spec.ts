import type { IDataContextState, IField, ISchema, IValues } from "herp-types";
import { CALENDAR_MODES } from "herp-types";
import { describe, expect, it } from "vitest";
import { resolveContextDetailed } from "../../../../../app/dataContext/useDataContextResolver";
import { CALENDAR_FORM_SCHEMA } from "./calendarFormSchema";
import { VIEW_ENTITY_FILTER } from "./viewEditorSchema";

/**
 * @file Tests of the hard coded schema of the calendar editor. It has every key of
 * viewType.calendar but the item actions and the settings. The time and the colour are blocks with
 * one kind each, every field picker filters the fields of the view entity by their types, the
 * display and the edit form are filtered by the view entity, and the background filter is built
 * against the view entity. The grid and snap steps offer the allowed minutes, the first day of the
 * week the weekdays from Monday. The filters are resolved with the real resolver against form
 * values and a cached entity.
 */

const ENTITY_HID = "Entity.6b083b9c0221c1d931f5c74e";
const WHEN_HID = "Field__dateRange.6b083b9c0dd843e5a53b49a6";
const STATUS_HID = "Field__enumeration.6b083b9d68b67bf5fbcc428f";

/** The field at a path of the schema. A list step goes into the items of a multiple. */
function fieldAt(path: string): IField {
    let schema: ISchema = CALENDAR_FORM_SCHEMA;
    let field: IField | undefined;
    for (const step of path.split(".")) {
        if (step === "[]") {
            field = field?.items as IField | undefined;
            schema = (field?.fields ?? {}) as ISchema;
            continue;
        }
        field = schema[step];
        if (!field) throw new Error(`No field at ${path}`);
        schema = (field.fields ?? {}) as ISchema;
    }
    return field as IField;
}

/** The reference settings of a reference field. */
function referenceOf(field: IField): { type?: string; filter?: string } {
    return (field as unknown as { reference?: { type?: string; filter?: string } }).reference ?? {};
}

/** Every field of the schema with its path, also the fields inside lists, documents and blocks. */
function allFields(schema: ISchema = CALENDAR_FORM_SCHEMA, prefix = ""): Array<[string, IField]> {
    return Object.entries(schema).flatMap(([key, field]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        const items = field.items as IField | undefined;
        const nested = (field.fields ?? items?.fields) as ISchema | undefined;
        return [[path, field] as [string, IField], ...(nested ? allFields(nested, path) : [])];
    });
}

/** A data context with form values and the cached view entity. */
function contextWith(values: Record<string, unknown>): IDataContextState {
    return {
        _hid: "",
        owner: {} as IDataContextState["owner"],
        root: false,
        data: {
            formValues: { values: { _hid: "", ...values } as unknown as IValues, schema: {} as never },
            references: {
                values: {
                    [ENTITY_HID]: { _hid: ENTITY_HID, fields: { when: { _hid: WHEN_HID }, status: { _hid: STATUS_HID } } },
                } as unknown as IValues,
                schema: {} as never,
            },
        },
    };
}

/** The resolved filter of a reference field at a form position. */
function resolvedFilter(path: string, position: string[]): unknown {
    const filter = JSON.parse(referenceOf(fieldAt(path)).filter ?? "{}") as IValues;
    return resolveContextDetailed(filter, contextWith({ entity: ENTITY_HID }), position).resolved;
}

describe("CALENDAR_FORM_SCHEMA", () => {
    it("has every calendar key but the item actions and the settings, the menu part of the sidebar edits the actions", () => {
        expect(Object.keys(CALENDAR_FORM_SCHEMA)).toEqual([
            "entity", "time", "title", "display", "color", "background", "editable", "createAction", "editForm",
            "modes", "defaultMode", "firstDayOfWeek", "slotMinutes", "snapMinutes", "dayStartHour", "dayEndHour", "hideWeekends",
        ]);
    });

    it("gives every field its own fixed id", () => {
        const ids = allFields().map(([, field]) => String(field._hid));

        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id.startsWith("calendarSettings.")).toBe(true);
    });

    it("shows the view entity but does not let it change", () => {
        expect(referenceOf(fieldAt("entity")).type).toBe("Entity");
        expect(fieldAt("entity").options?.disabled).toBe(true);
    });

    it("needs the time, its field or its start, and the value of a picked colour, the rest is optional", () => {
        const required = allFields().filter(([, field]) => !field.optional).map(([path]) => path);

        expect(required).toEqual([
            "time", "time.range", "time.range.field", "time.fields", "time.fields.start", "color.token", "color.field",
        ]);
    });

    it("has a time block with one date range field or single fields", () => {
        expect(fieldAt("time").fieldType).toBe("block");
        expect(Object.keys(fieldAt("time").fields ?? {})).toEqual(["range", "fields"]);
        expect(Object.keys(fieldAt("time.range").fields ?? {})).toEqual(["field"]);
        expect(Object.keys(fieldAt("time.fields").fields ?? {})).toEqual(["start", "end", "defaultDuration", "allDay"]);
        expect(fieldAt("time.fields.defaultDuration").fieldType).toBe("number");
        expect(fieldAt("time.fields.defaultDuration").options).toEqual({ min: 1 });
    });

    it("says that an all-day date field takes the day of the viewer and names the way to the same day everywhere", () => {
        const description = String(fieldAt("time.fields.allDay").description);

        expect(description).toContain("time zone of the viewer");
        expect(description).toContain("dateOnly");
        expect(description).toContain("date range");
    });

    it("says that a dateOnly end is the last day", () => {
        expect(String(fieldAt("time.fields.end").description)).toContain("A dateOnly end is the last day");
    });

    it.each([
        ["time.range.field", ["time", "range", "field"], ["dateRange"]],
        ["time.fields.start", ["time", "fields", "start"], ["date", "dateOnly"]],
        ["time.fields.end", ["time", "fields", "end"], ["date", "dateOnly"]],
        ["time.fields.allDay", ["time", "fields", "allDay"], ["boolean"]],
        ["color.field", ["color", "field"], ["enumeration"]],
    ])("offers for %s the fields of the view entity with the right types", (path, position, fieldTypes) => {
        expect(resolvedFilter(path, position)).toEqual({
            _hid: "",
            fields: { _hid: { $in: [WHEN_HID, STATUS_HID] }, fieldType: { $in: fieldTypes } },
        });
    });

    it.each(["display", "editForm"])("offers for %s only the documents of the view entity", (path) => {
        expect(referenceOf(fieldAt(path)).filter).toBe(VIEW_ENTITY_FILTER);
        expect(resolvedFilter(path, [path])).toEqual({ _hid: "", fields: { entity: { $eq: ENTITY_HID } } });
    });

    it("names the lists the pickers load", () => {
        const types = allFields()
            .filter(([, field]) => field.fieldType === "reference")
            .map(([path, field]) => [path, referenceOf(field).type]);

        expect(types).toEqual([
            ["entity", "Entity"],
            ["time.range.field", "Field__dateRange"],
            ["time.fields.start", "Field__date"],
            ["time.fields.end", "Field__date"],
            ["time.fields.allDay", "Field__boolean"],
            ["display", "Display"],
            ["color.field", "Field__enumeration"],
            ["createAction", "Menu"],
            ["editForm", "Form"],
        ]);
    });

    it("says that the create action must open a form, the menu list can not be filtered by that", () => {
        expect(referenceOf(fieldAt("createAction")).filter).toBeUndefined();
        expect(String(fieldAt("createAction").description)).toContain("opens a form");
    });

    it("has a colour block with a fixed colour in the colour picker or an enumeration field", () => {
        expect(fieldAt("color").fieldType).toBe("block");
        expect(Object.keys(fieldAt("color").fields ?? {})).toEqual(["token", "field"]);
        const token = fieldAt("color.token") as IField & { defaultInputWidget?: { widgetType?: string } };
        expect(token.fieldType).toBe("string");
        expect(token.defaultInputWidget?.widgetType).toBe("FieldWidgetType.67ce1a01b3f4e7a1c0d5e003");
    });

    it("builds the background filter against the view entity, with values from the context", () => {
        const filter = fieldAt("background.filter");

        expect(filter.fieldType).toBe("filter");
        expect(filter.allowDataInput).toBe(true);
        const resolved = resolveContextDetailed(
            { _hid: "", schema: filter.filterSchema } as unknown as IValues,
            contextWith({ entity: ENTITY_HID }),
            ["background", "filter"],
        ).resolved as Record<string, unknown>;
        expect(resolved.schema).toBe(ENTITY_HID);
    });

    it("offers the modes in the order of the switch, as a list and as the default", () => {
        const items = { month: "Month", week: "Week", workWeek: "Work week", day: "Day", agenda: "Agenda" };

        expect(fieldAt("modes").fieldType).toBe("multiple");
        expect(fieldAt("modes.[]").items).toEqual(items);
        expect(fieldAt("defaultMode").items).toEqual(items);
        expect(Object.keys(items)).toEqual([...CALENDAR_MODES]);
    });

    it("offers the weekdays from Monday, the allowed grid and snap minutes and the hours 0 to 24", () => {
        expect(fieldAt("firstDayOfWeek").items).toEqual({
            1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday", 7: "Sunday",
        });
        expect(fieldAt("slotMinutes").items).toEqual({ 15: "15 minutes", 30: "30 minutes", 60: "60 minutes" });
        expect(fieldAt("snapMinutes").items).toEqual({ 5: "5 minutes", 10: "10 minutes", 15: "15 minutes", 30: "30 minutes" });
        expect(fieldAt("dayStartHour").options).toEqual({ min: 0, max: 24 });
        expect(fieldAt("dayEndHour").options).toEqual({ min: 0, max: 24 });
        expect(fieldAt("editable").fieldType).toBe("boolean");
        expect(fieldAt("hideWeekends").fieldType).toBe("boolean");
    });
});
