import type { IField, ISchema } from "herp-types";
import isEmptyValue from "./isEmptyValue";

/**
 * @file Spec of the central empty-value rule, one block per field type: `false` and `0` are values,
 * strings are not trimmed, a measure without an amount is empty, a date range without a start is
 * empty, a back-reference without hits is empty, a document holding only its `_hid` is empty, and
 * composites recurse into their sub fields.
 */

const makeField = (fieldType: string, extra: Partial<IField> = {}): IField => ({
    _hid: `Field__${fieldType}.000000000000000000000000`,
    type: "field",
    bundle: "Bundle.000000000000000000000000",
    name: "stub",
    label: "Stub",
    fieldType,
    ...extra,
} as IField);

describe("isEmptyValue: generic (no field)", () => {
    it("treats undefined, null, '', [] and {} as empty", () => {
        for (const value of [undefined, null, "", [], {}]) {
            expect(isEmptyValue(undefined, value)).toBe(true);
        }
    });

    it("treats false and 0 as values", () => {
        expect(isEmptyValue(undefined, false)).toBe(false);
        expect(isEmptyValue(undefined, 0)).toBe(false);
    });

    it("does not trim strings", () => {
        expect(isEmptyValue(undefined, " ")).toBe(false);
    });

    it("treats an object holding only underscore keys as empty", () => {
        expect(isEmptyValue(undefined, { _hid: "x" })).toBe(true);
        expect(isEmptyValue(undefined, { _hid: "x", a: 1 })).toBe(false);
    });
});

describe("isEmptyValue: string", () => {
    const field = makeField("string");
    it("is empty for '', null and undefined only", () => {
        expect(isEmptyValue(field, "")).toBe(true);
        expect(isEmptyValue(field, null)).toBe(true);
        expect(isEmptyValue(field, undefined)).toBe(true);
        expect(isEmptyValue(field, "a")).toBe(false);
        expect(isEmptyValue(field, "  ")).toBe(false);
    });
});

describe("isEmptyValue: boolean", () => {
    const field = makeField("boolean");
    it("keeps false as a value", () => {
        expect(isEmptyValue(field, false)).toBe(false);
        expect(isEmptyValue(field, true)).toBe(false);
        expect(isEmptyValue(field, null)).toBe(true);
    });
});

describe("isEmptyValue: number", () => {
    const field = makeField("number");
    it("keeps 0 as a value", () => {
        expect(isEmptyValue(field, 0)).toBe(false);
        expect(isEmptyValue(field, undefined)).toBe(true);
    });
});

describe("isEmptyValue: percentage", () => {
    const field = makeField("percentage");
    it("keeps 0 as a value", () => {
        expect(isEmptyValue(field, 0)).toBe(false);
        expect(isEmptyValue(field, null)).toBe(true);
    });
});

describe("isEmptyValue: date", () => {
    const field = makeField("date");
    it("is empty without a date string", () => {
        expect(isEmptyValue(field, "")).toBe(true);
        expect(isEmptyValue(field, "2026-11-01T00:00:00.000Z")).toBe(false);
    });
});

describe("isEmptyValue: enumeration", () => {
    const field = makeField("enumeration");
    it("is empty without a key", () => {
        expect(isEmptyValue(field, "")).toBe(true);
        expect(isEmptyValue(field, "open")).toBe(false);
    });
});

describe("isEmptyValue: measure", () => {
    const field = makeField("measure");
    it("is empty without an amount", () => {
        expect(isEmptyValue(field, { unit: "EUR" })).toBe(true);
        expect(isEmptyValue(field, { amount: null, unit: "EUR" })).toBe(true);
        expect(isEmptyValue(field, { amount: "", unit: "EUR" })).toBe(true);
    });

    it("keeps an amount of 0 as a value", () => {
        expect(isEmptyValue(field, { amount: 0, unit: "EUR" })).toBe(false);
    });
});

describe("isEmptyValue: dateRange", () => {
    const field = makeField("dateRange");
    it("is empty as {} or without a start", () => {
        expect(isEmptyValue(field, {})).toBe(true);
        expect(isEmptyValue(field, { allDay: false, timeZone: "Europe/Berlin" })).toBe(true);
        expect(isEmptyValue(field, { startLocal: null, endLocal: "2026-11-24T10:00" })).toBe(true);
        expect(isEmptyValue(field, { startLocal: "", endLocal: "", allDay: true })).toBe(true);
    });

    it("keeps a value with a start", () => {
        expect(isEmptyValue(field, { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "UTC" })).toBe(false);
        expect(isEmptyValue(field, { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true })).toBe(false);
    });
});

describe("isEmptyValue: reference", () => {
    const field = makeField("reference");
    it("is empty as '', null or undefined", () => {
        expect(isEmptyValue(field, "")).toBe(true);
        expect(isEmptyValue(field, null)).toBe(true);
    });

    it("keeps an id and a populated document as values", () => {
        expect(isEmptyValue(field, "Content__x.000000000000000000000001")).toBe(false);
        expect(isEmptyValue(field, { _hid: "Content__x.000000000000000000000001" })).toBe(false);
    });
});

describe("isEmptyValue: asset", () => {
    const field = makeField("asset");
    it("keeps a populated asset as a value", () => {
        expect(isEmptyValue(field, { _hid: "Content__system__assets.000000000000000000000001" })).toBe(false);
        expect(isEmptyValue(field, "")).toBe(true);
    });
});

describe("isEmptyValue: vocabulary", () => {
    const field = makeField("vocabulary");
    it("is empty only without a term", () => {
        expect(isEmptyValue(field, undefined)).toBe(true);
        expect(isEmptyValue(field, "red")).toBe(false);
    });
});

describe("isEmptyValue: multiple", () => {
    const field = makeField("multiple", { items: makeField("string") });
    it("is empty without items", () => {
        expect(isEmptyValue(field, [])).toBe(true);
        expect(isEmptyValue(field, undefined)).toBe(true);
        expect(isEmptyValue(field, ["a"])).toBe(false);
    });
});

describe("isEmptyValue: referenceMultiple", () => {
    const field = makeField("referenceMultiple");
    it("is empty without references", () => {
        expect(isEmptyValue(field, [])).toBe(true);
        expect(isEmptyValue(field, ["Content__x.000000000000000000000001"])).toBe(false);
    });
});

describe("isEmptyValue: referenceBackwards", () => {
    const field = makeField("referenceBackwards");
    it("is empty without hits", () => {
        expect(isEmptyValue(field, [])).toBe(true);
        expect(isEmptyValue(field, undefined)).toBe(true);
        expect(isEmptyValue(field, [{ _hid: "Content__x.000000000000000000000001" }])).toBe(false);
    });
});

describe("isEmptyValue: document", () => {
    const fields: ISchema = { title: makeField("string"), done: makeField("boolean") };
    const field = makeField("document", { fields });

    it("is empty when it holds only its _hid", () => {
        expect(isEmptyValue(field, { _hid: "x" })).toBe(true);
    });

    it("is empty when every sub field is empty", () => {
        expect(isEmptyValue(field, { _hid: "x", title: "", done: null })).toBe(true);
    });

    it("has a value when a sub field has one (false included)", () => {
        expect(isEmptyValue(field, { _hid: "x", done: false })).toBe(false);
        expect(isEmptyValue(field, { title: "a" })).toBe(false);
    });
});

describe("isEmptyValue: block", () => {
    const branch = makeField("document", { fields: { amount: makeField("number") } });
    const field = makeField("block", { fields: { price: branch } });

    it("recurses into the chosen branch", () => {
        expect(isEmptyValue(field, { price: { _hid: "x" } })).toBe(true);
        expect(isEmptyValue(field, { price: { amount: 0 } })).toBe(false);
    });
});

describe("isEmptyValue: keyValue", () => {
    const field = makeField("keyValue", { items: makeField("number") });
    it("is empty without entries holding a value", () => {
        expect(isEmptyValue(field, {})).toBe(true);
        expect(isEmptyValue(field, { a: null })).toBe(true);
        expect(isEmptyValue(field, { a: 0 })).toBe(false);
    });
});

describe("isEmptyValue: dynamicDocumentValues", () => {
    const field = makeField("dynamicDocumentValues");
    it("applies the generic rules to its flat values", () => {
        expect(isEmptyValue(field, { width: null, material: "" })).toBe(true);
        expect(isEmptyValue(field, { width: 0 })).toBe(false);
    });
});
