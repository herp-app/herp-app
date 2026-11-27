import type { IDataContextState, IField, ISchema, IValues } from "herp-types";
import { PLANNER_MAX_WEEKS } from "herp-types";
import { describe, expect, it } from "vitest";
import { resolveContextDetailed } from "../../../../../app/dataContext/useDataContextResolver";
import { PLANNER_FORM_SCHEMA } from "./plannerFormSchema";
import { VIEW_ENTITY_FILTER } from "./viewEditorSchema";

/**
 * @file Tests of the hard coded schema of the planner editor. Every field picker filters the fields
 * of the right entity by their types (E23 D2), the day field takes only optional fields, the card
 * display and the edit form are filtered by the view entity (D3), and the limit is a block with a
 * fixed value or records of another entity with a filter on that entity. The filters are resolved
 * with the real resolver against form values and a cached entity.
 */

const ENTITY_HID = "Entity.6b053bb75b0ea4786938e0cb";
const LIMIT_ENTITY_HID = "Entity.6b053bb8c5a337c75a5198ce";
const DUE_HID = "Field__dateOnly.6b053bb8a03910c78aef1fc6";
const POINTS_HID = "Field__number.6b053bbbda5bf7639b004190";
const LIMIT_DAY_HID = "Field__date.6b053bbbbafa19a53451e1e9";

/** The field at a path of the schema. A list step goes into the items of a multiple. */
function fieldAt(path: string): IField {
    let schema: ISchema = PLANNER_FORM_SCHEMA;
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
function allFields(schema: ISchema = PLANNER_FORM_SCHEMA, prefix = ""): Array<[string, IField]> {
    return Object.entries(schema).flatMap(([key, field]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        const items = field.items as IField | undefined;
        const nested = (field.fields ?? items?.fields) as ISchema | undefined;
        return [[path, field] as [string, IField], ...(nested ? allFields(nested, path) : [])];
    });
}

/** A data context with form values and the cached entities. */
function contextWith(values: Record<string, unknown>): IDataContextState {
    return {
        _hid: "",
        owner: {} as IDataContextState["owner"],
        root: false,
        data: {
            formValues: { values: { _hid: "", ...values } as unknown as IValues, schema: {} as never },
            references: {
                values: {
                    [ENTITY_HID]: { _hid: ENTITY_HID, fields: { due: { _hid: DUE_HID }, points: { _hid: POINTS_HID } } },
                    [LIMIT_ENTITY_HID]: { _hid: LIMIT_ENTITY_HID, fields: { day: { _hid: LIMIT_DAY_HID } } },
                } as unknown as IValues,
                schema: {} as never,
            },
        },
    };
}

/** The resolved filter of a reference field at a form position. */
function resolvedFilter(path: string, values: Record<string, unknown>, position: string[]): unknown {
    const filter = JSON.parse(referenceOf(fieldAt(path)).filter ?? "{}") as IValues;
    return resolveContextDetailed(filter, contextWith(values), position).resolved;
}

describe("PLANNER_FORM_SCHEMA", () => {
    it("has the planner keys of the editor and no item actions, the menu part of the sidebar edits them", () => {
        expect(Object.keys(PLANNER_FORM_SCHEMA)).toEqual([
            "entity", "dateField", "rankField", "pinField", "groupField", "cardDisplay", "editForm", "capacities", "range", "backlog",
        ]);
    });

    it("gives every field its own fixed id", () => {
        const ids = allFields().map(([, field]) => String(field._hid));

        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id.startsWith("plannerSettings.")).toBe(true);
    });

    it("shows the view entity but does not let it change", () => {
        expect(referenceOf(fieldAt("entity")).type).toBe("Entity");
        expect(fieldAt("entity").options?.disabled).toBe(true);
    });

    it("needs the day, the rank and the card display, the rest is optional", () => {
        const required = allFields().filter(([, field]) => !field.optional).map(([path]) => path);

        expect(required).toEqual([
            "dateField", "rankField", "cardDisplay",
            "capacities.key", "capacities.label", "capacities.sumField",
            "capacities.limit.value", "capacities.limit.fromEntity",
            "capacities.limit.fromEntity.entity", "capacities.limit.fromEntity.dateField", "capacities.limit.fromEntity.valueField",
        ]);
    });

    it.each([
        ["dateField", { $in: ["dateOnly", "date"] }, { optional: true }],
        ["rankField", { $in: ["number"] }, { unique: { $ne: true } }],
        ["pinField", { $in: ["boolean"] }, {}],
        ["groupField", { $in: ["string", "enumeration", "reference"] }, {}],
        ["backlog.sortField", { $in: ["string", "number", "date", "dateOnly", "enumeration", "boolean"] }, {}],
    ])("offers for %s the fields of the view entity with the right types", (path, fieldType, extra) => {
        expect(resolvedFilter(path, { entity: ENTITY_HID }, path.split("."))).toEqual({
            _hid: "",
            fields: { _hid: { $in: [DUE_HID, POINTS_HID] }, fieldType, ...extra },
        });
    });

    it("offers for the sum field of a capacity the number fields of the view entity", () => {
        expect(resolvedFilter("capacities.[].sumField", { entity: ENTITY_HID }, ["capacities", "0", "sumField"])).toEqual({
            _hid: "",
            fields: { _hid: { $in: [DUE_HID, POINTS_HID] }, fieldType: { $in: ["number"] } },
        });
    });

    it("offers for the day and the value of a limit the fields of the limit entity of that capacity", () => {
        const values = {
            entity: ENTITY_HID,
            capacities: [{ limit: { value: 3 } }, { limit: { fromEntity: { entity: LIMIT_ENTITY_HID } } }],
        };
        const position = ["capacities", "1", "limit", "fromEntity"];

        expect(resolvedFilter("capacities.[].limit.fromEntity.dateField", values, [...position, "dateField"])).toEqual({
            _hid: "",
            fields: { _hid: { $in: [LIMIT_DAY_HID] }, fieldType: { $in: ["dateOnly", "date"] } },
        });
        expect(resolvedFilter("capacities.[].limit.fromEntity.valueField", values, [...position, "valueField"])).toEqual({
            _hid: "",
            fields: { _hid: { $in: [LIMIT_DAY_HID] }, fieldType: { $in: ["number"] } },
        });
    });

    it("waits with the limit fields until the limit entity is picked", () => {
        const filter = JSON.parse(referenceOf(fieldAt("capacities.[].limit.fromEntity.dateField")).filter ?? "{}") as IValues;
        const out = resolveContextDetailed(filter, contextWith({ capacities: [{ limit: { fromEntity: {} } }] }), ["capacities", "0", "limit", "fromEntity", "dateField"]);

        expect(out.unresolved.length).toBe(1);
    });

    it.each(["cardDisplay", "editForm"])("offers for %s only the documents of the view entity", (path) => {
        expect(referenceOf(fieldAt(path)).filter).toBe(VIEW_ENTITY_FILTER);
        expect(resolvedFilter(path, { entity: ENTITY_HID }, [path])).toEqual({ _hid: "", fields: { entity: { $eq: ENTITY_HID } } });
    });

    it("names the lists the pickers load", () => {
        const types = allFields()
            .filter(([, field]) => field.fieldType === "reference")
            .map(([path, field]) => [path, referenceOf(field).type]);

        expect(types).toEqual([
            ["entity", "Entity"],
            ["dateField", "Field__dateOnly"],
            ["rankField", "Field__number"],
            ["pinField", "Field__boolean"],
            ["groupField", "Field__string"],
            ["cardDisplay", "Display"],
            ["editForm", "Form"],
            ["capacities.sumField", "Field__number"],
            ["capacities.limit.fromEntity.entity", "Entity"],
            ["capacities.limit.fromEntity.dateField", "Field__dateOnly"],
            ["capacities.limit.fromEntity.valueField", "Field__number"],
            ["backlog.sortField", "Field"],
        ]);
    });

    it("has a limit block with a fixed value or records of another entity", () => {
        const limit = fieldAt("capacities.[].limit");

        expect(limit.fieldType).toBe("block");
        expect(Object.keys(limit.fields ?? {})).toEqual(["value", "fromEntity"]);
        expect(fieldAt("capacities.[].limit.value").fieldType).toBe("number");
        expect(Object.keys(fieldAt("capacities.[].limit.fromEntity").fields ?? {})).toEqual(["entity", "dateField", "valueField", "filter"]);
    });

    it("builds the limit filter against the limit entity next to it, with values from the context", () => {
        const filter = fieldAt("capacities.[].limit.fromEntity.filter");

        expect(filter.fieldType).toBe("filter");
        expect(filter.filterSchema).toBe("{{context(formValues:./entity)}}");
        expect(filter.allowDataInput).toBe(true);
    });

    it("takes 1 to the most weeks, the days of the week from Monday and the two sort directions", () => {
        expect(fieldAt("range.weeks").options).toEqual({ min: 1, max: PLANNER_MAX_WEEKS });
        expect(fieldAt("range.firstDayOfWeek").items).toEqual({
            1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday", 7: "Sunday",
        });
        expect(fieldAt("backlog.sortDirection").items).toEqual({ asc: "Ascending", desc: "Descending" });
        expect(fieldAt("range.hideWeekends").fieldType).toBe("boolean");
        expect(fieldAt("backlog.enabled").fieldType).toBe("boolean");
    });
});
