import type { IField, ISchema } from "herp-types";
import { fieldTypeOf, toHid } from "herp-types";
import defaultValuesFromSchema from "./defaultValuesFromSchema";

/**
 * @file Spec of the create-mode start values a form gets from its schema's defaults. Every default
 * except undefined, null and an empty text ('') counts, the falsy ones false and 0 included — the
 * same rule the shared generateFieldState seeds a form with. An empty text is no default for any
 * field type, a string included, and a string default on a number field is still none.
 */

const makeField = (fieldType: string, extra: Partial<IField> = {}): IField => ({
    _hid: toHid(fieldTypeOf(fieldType), "000000000000000000000000"),
    type: "field",
    bundle: "Bundle.000000000000000000000000",
    name: "stub",
    label: "Stub",
    fieldType,
    ...extra,
} as IField);

describe("defaultValuesFromSchema", () => {
    it("takes falsy defaults (false, 0) like any other", () => {
        const schema: ISchema = {
            enabled: makeField("boolean", { defaultValue: false }),
            weight: makeField("number", { defaultValue: 0 }),
            title: makeField("string", { defaultValue: "draft" }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "", enabled: false, weight: 0, title: "draft" });
    });

    it("leaves out an empty text default ('') for every field type, a string included", () => {
        const schema: ISchema = {
            note: makeField("string", { defaultValue: "" }),
            kind: makeField("enumeration", { defaultValue: "", items: { low: "Low", high: "High" } }),
            due: makeField("date", { defaultValue: "" }),
            flag: makeField("boolean", { defaultValue: "" }),
            tags: makeField("multiple", { defaultValue: "", items: makeField("string") }),
            title: makeField("string", { defaultValue: "draft" }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "", title: "draft" });
    });

    it("leaves out a document whose only default is an empty text, and list items seeded from one", () => {
        const schema: ISchema = {
            smtp: makeField("document", { fields: { host: makeField("string", { defaultValue: "" }) } }),
            hosts: makeField("multiple", { options: { min: 2 }, items: makeField("string", { defaultValue: "" }) }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "", hosts: [] });
    });

    it("leaves out fields without a default and a null default", () => {
        const schema: ISchema = {
            plain: makeField("string"),
            cleared: makeField("string", { defaultValue: null }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "" });
    });

    it("still ignores a string default on a number field", () => {
        const schema: ISchema = { index: makeField("number", { defaultValue: "{{index()}}" }) };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "" });
    });

    it("fills a document from its sub-fields' falsy defaults", () => {
        const schema: ISchema = {
            smtp: makeField("document", {
                fields: {
                    host: makeField("string"),
                    tls: makeField("boolean", { defaultValue: false }),
                    port: makeField("number", { defaultValue: 0 }),
                },
            }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "", smtp: { _hid: "", tls: false, port: 0 } });
    });

    it("fills a list's minimum items with a falsy item default", () => {
        const schema: ISchema = {
            flags: makeField("multiple", { options: { min: 2 }, items: makeField("boolean", { defaultValue: false }) }),
        };

        expect(defaultValuesFromSchema(schema)).toEqual({ _hid: "", flags: [false, false] });
    });
});
