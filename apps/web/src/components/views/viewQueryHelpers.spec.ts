import type { IField, IFilter, IFilterFields } from "herp-types";
import { describe, expect, it } from "vitest";
import { mergeFilters } from "../filter/mergeFilters";
import { andBranch, fieldKeyOf, hasFilterConditions } from "./viewQueryHelpers";

/**
 * @file Tests the small query helpers of the views. hasFilterConditions says if a stored filter
 * text holds a condition. andBranch puts a condition as its own branch under `$and`, so that
 * mergeFilters only appends it and never replaces or widens a condition of the view. fieldKeyOf
 * finds the key of a configured field in its entity by the hid of the field, and by its name when
 * no hid matches.
 */

const OPEN: IFilterFields = { status: { $eq: "open" } };
const LATE: IFilterFields = { late: { $eq: true } };
const NO_DATE: IFilterFields = { $or: [{ date: { $exists: false } }, { date: { $eq: null } }] };

function fieldNamed(name: string): IField {
    return { _hid: `Field.${name}`, type: "field", fieldType: "string", bundle: "shop", name, label: name };
}

describe("hasFilterConditions", () => {

    it.each<[string, string | undefined]>([
        ["no text", undefined],
        ["an empty text", ""],
        ["text that is no JSON", "{not json"],
        ["JSON null", "null"],
        ["a JSON number", "5"],
        ["a JSON string", "\"status\""],
        ["a JSON array", "[]"],
        ["a filter without fields", "{\"_hid\":\"\"}"],
        ["a filter with fields null", "{\"_hid\":\"\",\"fields\":null}"],
        ["a filter with empty fields", "{\"_hid\":\"\",\"fields\":{}}"],
    ])("finds no condition in %s", (_name, serialized) => {
        expect(hasFilterConditions(serialized)).toBe(false);
    });

    it.each<[string, string]>([
        ["a field condition", "{\"_hid\":\"\",\"fields\":{\"status\":{\"$eq\":\"open\"}}}"],
        ["an $or group without an hid", "{\"fields\":{\"$or\":[{\"late\":{\"$eq\":true}}]}}"],
        ["a condition that waits for a context value", "{\"_hid\":\"\",\"fields\":{\"ticket\":{\"$in\":[\"{{context(contentId:/contentId;defaultValue:-)}}\"]}}}"],
    ])("finds %s", (_name, serialized) => {
        expect(hasFilterConditions(serialized)).toBe(true);
    });
});

describe("andBranch", () => {

    it("puts the fields of a filter as one branch under $and, with an empty hid", () => {
        expect(andBranch({ _hid: "Filter.1", fields: { ...OPEN, ...LATE } })).toEqual({
            _hid: "",
            fields: { $and: [{ ...OPEN, ...LATE }] },
        });
    });

    it("puts plain fields as one branch under $and", () => {
        expect(andBranch(OPEN)).toEqual({ _hid: "", fields: { $and: [OPEN] } });
        expect(andBranch(NO_DATE)).toEqual({ _hid: "", fields: { $and: [NO_DATE] } });
    });

    it.each<[string, IFilter | IFilterFields | undefined]>([
        ["no condition", undefined],
        ["empty fields", {}],
        ["a filter with empty fields", { _hid: "", fields: {} }],
        ["a filter without fields", { _hid: "", fields: undefined } as unknown as IFilter],
    ])("gives undefined for %s", (_name, condition) => {
        expect(andBranch(condition)).toBeUndefined();
    });

    it("reads only a text hid together with fields as a filter", () => {
        // A short form condition on the hid, and a condition on a field that is called "fields".
        const hidOnly = { _hid: "Content__shop__orders.1" } as unknown as IFilterFields;
        const fieldsField: IFilterFields = { fields: { $eq: "x" }, _hid: { $in: ["Content__shop__orders.1"] } };
        expect(andBranch(hidOnly)).toEqual({ _hid: "", fields: { $and: [hidOnly] } });
        expect(andBranch(fieldsField)).toEqual({ _hid: "", fields: { $and: [fieldsField] } });
    });

    describe("with mergeFilters", () => {
        const viewFilter: IFilter = { _hid: "", fields: { $or: [OPEN, LATE] } };

        it("keeps an $or group of the view and the $or group of the branch apart", () => {
            const merged = mergeFilters(viewFilter, andBranch(NO_DATE));
            expect(merged?.fields).toEqual({ $or: [OPEN, LATE], $and: [NO_DATE] });
        });

        it("does not replace a condition of the view on the same field", () => {
            const view: IFilter = { _hid: "", fields: { date: { $gte: "2026-11-01" } } };
            const merged = mergeFilters(view, andBranch({ date: { $lt: "2026-12-01" } }));
            expect(merged?.fields).toEqual({ date: { $gte: "2026-11-01" }, $and: [{ date: { $lt: "2026-12-01" } }] });
        });

        it("appends the branch after the $and of the view, and a second branch after the first", () => {
            const view: IFilter = { _hid: "", fields: { $and: [OPEN] } };
            const merged = mergeFilters(view, andBranch(LATE), andBranch(NO_DATE));
            expect(merged?.fields).toEqual({ $and: [OPEN, LATE, NO_DATE] });
        });

        it("leaves the view filter as it is when the branch is empty", () => {
            expect(mergeFilters(viewFilter, andBranch({}))).toBe(viewFilter);
        });
    });
});

describe("fieldKeyOf", () => {

    const entity = {
        fields: {
            customer: fieldNamed("orderCustomer"),
            // Key and name of these two are swapped, the match goes by name.
            buyer: fieldNamed("seller"),
            seller: fieldNamed("buyer"),
        },
    };

    it("gives the key the entity has for a field of the same name", () => {
        expect(fieldKeyOf(entity, fieldNamed("orderCustomer"))).toBe("customer");
    });

    it("matches by the name of the field, not by the key", () => {
        expect(fieldKeyOf(entity, fieldNamed("buyer"))).toBe("seller");
        expect(fieldKeyOf(entity, { name: "seller" })).toBe("buyer");
    });

    it("gives the name of the field when the entity does not know it", () => {
        expect(fieldKeyOf(entity, fieldNamed("unknown"))).toBe("unknown");
    });

    it("gives the name of the field when there is no entity or the entity has no fields", () => {
        expect(fieldKeyOf(undefined, fieldNamed("orderCustomer"))).toBe("orderCustomer");
        expect(fieldKeyOf({}, fieldNamed("orderCustomer"))).toBe("orderCustomer");
    });

    it("gives the first key when two fields of the entity have the same name", () => {
        const twice = { fields: { first: fieldNamed("dup"), second: fieldNamed("dup") } };
        expect(fieldKeyOf(twice, { name: "dup" })).toBe("first");
    });

    describe("by hid", () => {
        const DATE_HID = "Field__dateOnly.6a0f3c2e9b1d4e7f8a2c5b10";
        const OTHER_HID = "Field__dateOnly.6a0f3c2e9b1d4e7f8a2c5b11";

        function fieldWith(hid: string, name: string): IField {
            return { ...fieldNamed(name), _hid: hid, fieldType: "dateOnly" };
        }

        it("gives the key of the field with the same hid when two fields have the same name", () => {
            const twice = { fields: { first: fieldWith(OTHER_HID, "date"), second: fieldWith(DATE_HID, "date") } };
            expect(fieldKeyOf(twice, fieldWith(DATE_HID, "date"))).toBe("second");
        });

        it("prefers the hid over a field with the same name under another key", () => {
            const entity = { fields: { start: fieldWith(OTHER_HID, "start"), begin: fieldWith(DATE_HID, "begin") } };
            expect(fieldKeyOf(entity, fieldWith(DATE_HID, "start"))).toBe("begin");
        });

        it("reads a populated hid of the configured field", () => {
            const entity = { fields: { first: fieldWith(OTHER_HID, "date"), second: fieldWith(DATE_HID, "date") } };
            expect(fieldKeyOf(entity, { name: "date", _hid: { _hid: DATE_HID } })).toBe("second");
        });

        it("matches an entity field that is only a hid", () => {
            // An entity that is not populated keeps its fields as hids.
            const entity = { fields: { first: OTHER_HID, second: DATE_HID } as unknown as Record<string, IField> };
            expect(fieldKeyOf(entity, fieldWith(DATE_HID, "date"))).toBe("second");
        });

        it("matches by name when no field of the entity has the hid", () => {
            const entity = { fields: { start: fieldWith(OTHER_HID, "date") } };
            expect(fieldKeyOf(entity, fieldWith(DATE_HID, "date"))).toBe("start");
        });

        it("matches by name when the configured field has an empty hid", () => {
            const entity = { fields: { start: fieldWith(OTHER_HID, "date"), blank: { ...fieldWith("", "other") } } };
            expect(fieldKeyOf(entity, { name: "date", _hid: "" })).toBe("start");
        });

        it("gives the name when neither hid nor name match", () => {
            const entity = { fields: { start: fieldWith(OTHER_HID, "begin") } };
            expect(fieldKeyOf(entity, fieldWith(DATE_HID, "date"))).toBe("date");
        });
    });
});
