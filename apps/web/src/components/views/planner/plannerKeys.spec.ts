import type { IEntity, IField } from "herp-types";
import { describe, expect, it } from "vitest";
import { plannerFieldOf, plannerSetupOf } from "./plannerKeys";

/**
 * @file Unit tests of how a planner finds the keys of its fields. The view config holds a field as a
 * loaded object or, per decision D2, as a typed hid like "Field__dateOnly.<hex>". Both are found in
 * the entity by hid first, so two fields with the same name stay apart. A planner without a date or
 * rank field, or with a date field of another type, has no setup and loads nothing.
 */

const field = (hid: string, name: string, fieldType: string, optional?: boolean): IField => ({
    _hid: hid, type: "field", fieldType, bundle: "test", name, label: name, ...(optional === undefined ? {} : { optional }),
});

const plannedDate = field("Field__dateOnly.a1", "plannedDate", "dateOnly", true);
const planRank = field("Field__number.a2", "planRank", "number");
const planPinned = field("Field__boolean.a3", "planPinned", "boolean");
const groupKey = field("Field__string.a4", "groupKey", "string");
const otherRank = field("Field__number.b2", "planRank", "number");

const entity: Pick<IEntity, "fields"> = {
    fields: { plannedDate, planRank, planPinned, groupKey, secondRank: otherRank },
};

describe("plannerFieldOf", () => {
    it("finds a loaded field object by its hid", () => {
        expect(plannerFieldOf(entity, otherRank)).toEqual({ key: "secondRank", fieldType: "number", field: otherRank });
    });

    it("finds a typed hid in the entity", () => {
        expect(plannerFieldOf(entity, "Field__dateOnly.a1")).toEqual({ key: "plannedDate", fieldType: "dateOnly", field: plannedDate });
        expect(plannerFieldOf(entity, { _hid: "Field__number.b2" })).toEqual({ key: "secondRank", fieldType: "number", field: otherRank });
    });

    it("reads the type from the hid when the entity holds only hids", () => {
        const flat = { fields: { plannedDate: "Field__date.a1" } as unknown as IEntity["fields"] };
        expect(plannerFieldOf(flat, "Field__date.a1")).toEqual({ key: "plannedDate", fieldType: "date", field: undefined });
    });

    it("gives no type for a hid without a field type", () => {
        const old = { fields: { plannedDate: "Field.a9" } as unknown as IEntity["fields"] };
        expect(plannerFieldOf(old, "Field.a9")).toEqual({ key: "plannedDate", fieldType: undefined, field: undefined });
    });

    it("gives nothing for a hid the entity does not have, or no field", () => {
        expect(plannerFieldOf(entity, "Field__dateOnly.ff")).toBeUndefined();
        expect(plannerFieldOf(entity, undefined)).toBeUndefined();
        expect(plannerFieldOf(entity, "")).toBeUndefined();
        // a new field without a hid yet is never found by an empty hid
        expect(plannerFieldOf({ fields: { draft: { name: "draft" } as IField } }, "")).toBeUndefined();
        expect(plannerFieldOf(undefined, "Field__dateOnly.a1")).toBeUndefined();
    });

    it("keeps the name as key for a loaded field object that the entity does not list", () => {
        const loose = field("Field__number.c9", "looseRank", "number");
        expect(plannerFieldOf(entity, loose)).toEqual({ key: "looseRank", fieldType: "number", field: loose });
    });
});

describe("plannerSetupOf", () => {
    it("gives the keys, the type and the optional flag of the date field", () => {
        expect(plannerSetupOf(entity, { dateField: plannedDate, rankField: planRank, pinField: planPinned, groupField: groupKey })).toEqual({
            keys: { dateKey: "plannedDate", rankKey: "planRank", pinKey: "planPinned", groupKey: "groupKey" },
            dateFieldType: "dateOnly",
            dateOptional: true,
        });
    });

    it("works with typed hids and leaves out a pin or group the planner does not have", () => {
        expect(plannerSetupOf(entity, { dateField: "Field__dateOnly.a1", rankField: "Field__number.b2" })).toEqual({
            keys: { dateKey: "plannedDate", rankKey: "secondRank" },
            dateFieldType: "dateOnly",
            dateOptional: true,
        });
    });

    it("says a required date field is not optional", () => {
        const required = field("Field__date.d1", "due", "date");
        const withRequired = { fields: { ...entity.fields, due: required } };
        expect(plannerSetupOf(withRequired, { dateField: required, rankField: planRank })?.dateOptional).toBe(false);
    });

    it("gives no setup without a date or rank field, or for a date field of another type", () => {
        expect(plannerSetupOf(entity, { rankField: planRank })).toBeUndefined();
        expect(plannerSetupOf(entity, { dateField: plannedDate })).toBeUndefined();
        expect(plannerSetupOf(entity, { dateField: groupKey, rankField: planRank })).toBeUndefined();
        expect(plannerSetupOf(entity, { dateField: "Field__dateOnly.ff", rankField: planRank })).toBeUndefined();
        expect(plannerSetupOf(entity, undefined)).toBeUndefined();
    });

    it("leaves out a pin or group field the entity does not have", () => {
        expect(plannerSetupOf(entity, { dateField: plannedDate, rankField: planRank, pinField: "Field__boolean.ff", groupField: "Field__string.ff" })?.keys)
            .toEqual({ dateKey: "plannedDate", rankKey: "planRank" });
    });
});
