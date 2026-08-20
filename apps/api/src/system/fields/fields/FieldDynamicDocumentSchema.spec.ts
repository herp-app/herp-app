import { jest } from '@jest/globals';
import type { IField } from "../Field.js";

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../../utils/idProvider/IdProvider', () => {
    return {
        default: jest.fn().mockImplementation(() => {
            return { toString: () => 'Field__dynamicDocumentSchema.60225da27a5b7d4bff0bf776' };
        }),
    };
});

const { default: FieldDynamicDocumentSchema } = await import("./FieldDynamicDocumentSchema.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function makeField(options?: Record<string, unknown>, inheritFrom?: { referenceField: string; schemaField: string }) {
    return new FieldDynamicDocumentSchema({
        _hid: "Field__dynamicDocumentSchema.60225da27a5b7d4bff0bf776",
        type: "field",
        bundle: BUNDLE,
        name: "attributes",
        label: "Attributes",
        fieldType: "dynamicDocumentSchema",
        optional: true,
        ...(inheritFrom ? { inheritFrom } : {}),
        ...(options ? { options } : {}),
    });
}

function entry(fieldType: string, extra: Record<string, unknown> = {}): IField {
    return {
        type: "field",
        bundle: BUNDLE,
        name: "entry",
        label: "Entry",
        fieldType,
        optional: true,
        ...extra,
    } as unknown as IField;
}

const CREATE = { validationMode: ValidationMode.create };

describe("FieldDynamicDocumentSchema", () => {

    it("accepts a flat schema of plain values", () => {
        const field = makeField();
        const value = { width: entry("number"), material: entry("string") };

        const output = field.validate(CREATE, value) as Record<string, IField>;

        expect(Object.keys(output).sort()).toEqual(["material", "width"]);
    });


    it("accepts a repeatable group — a list of a flat document", () => {
        const field = makeField();
        const value = {
            printJobs: entry("multiple", {
                items: entry("document", {
                    fields: { placement: entry("string"), printSize: entry("number") },
                }),
            }),
        };

        expect(() => field.validate(CREATE, value)).not.toThrow();
    });


    it("rejects a bare document entry — values must stay flat", () => {
        const field = makeField();
        const value = { size: entry("document", { fields: { width: entry("number") } }) };

        expect(() => field.validate(CREATE, value)).toThrow();
    });


    it("rejects a block entry", () => {
        const field = makeField();
        const value = { variant: entry("block", { fields: { a: entry("string") } }) };

        expect(() => field.validate(CREATE, value)).toThrow();
    });


    it("rejects a nested group — a group may only hold plain values", () => {
        const field = makeField();
        const value = {
            printJobs: entry("multiple", {
                items: entry("document", {
                    fields: { nested: entry("multiple", { items: entry("string") }) },
                }),
            }),
        };

        expect(() => field.validate(CREATE, value)).toThrow();
    });


    it("enforces allowedFieldTypes, for entries and group members alike", () => {
        const field = makeField({ allowedFieldTypes: ["string", "number", "multiple", "document"] });

        expect(() => field.validate(CREATE, { flag: entry("boolean") })).toThrow();

        const groupWithForbiddenMember = {
            jobs: entry("multiple", {
                items: entry("document", { fields: { flag: entry("boolean") } }),
            }),
        };
        expect(() => field.validate(CREATE, groupWithForbiddenMember)).toThrow();

        expect(() => field.validate(CREATE, { title: entry("string") })).not.toThrow();
    });


    it("caps the number of entries with maxFields", () => {
        const field = makeField({ maxFields: 1 });

        expect(() => field.validate(CREATE, { a: entry("string") })).not.toThrow();
        expect(() => field.validate(CREATE, { a: entry("string"), b: entry("string") })).toThrow();
    });


    it("keeps the inheritFrom declaration in its definition", () => {
        const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });

        expect(field.getDefinition().inheritFrom).toEqual({ referenceField: "productType", schemaField: "attributes" });
    });


    it("passes stored values through on saveLoad without re-gating them", () => {
        const field = makeField({ allowedFieldTypes: ["string"] });
        // A type that is no longer allowed must not make an existing record unreadable.
        const value = { legacy: entry("boolean") };

        expect(() => field.validate({ validationMode: ValidationMode.saveLoad }, value)).not.toThrow();
    });


});
