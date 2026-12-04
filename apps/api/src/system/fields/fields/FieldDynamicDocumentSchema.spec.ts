import { jest } from '@jest/globals';
import type { IField } from "../Field.js";
import type { RecordReader } from "../../schemas/ISchema.js";

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../../utils/idProvider/IdProvider', () => {
    return {
        default: jest.fn().mockImplementation(() => {
            return { toString: () => 'Field__dynamicDocumentSchema.60225da27a5b7d4bff0bf776' };
        }),
    };
});

// The inherited schema is loaded lazily through ContentService — mocked, so the preparation tests
// stay unit tests. Which record a load reads is seen through the id it is asked for.
const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();
jest.unstable_mockModule('../../content/ContentService.js', () => ({
    default: { getInstance: () => ({ getByHerpId }) },
}));

const { default: FieldDynamicDocumentSchema } = await import("./FieldDynamicDocumentSchema.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");
const { default: ValidationError, ValidationErrorType } = await import("../../schemas/ValidationError.js");

/**
 * @file Unit tests of FieldDynamicDocumentSchema: which entries a record-authored schema accepts,
 * inheritance (the inherited schema read from the record the sibling reference stores, at its
 * declared type and with system context, so the add-only rule holds for every writer), updates,
 * embedded widgets, and errors that name what an entry lacks. An entry does not take the key
 * `feature` of a field configuration.
 */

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


    it("keeps the explicit order of an entry (a map's key order is not a value)", () => {
        const field = makeField();
        const value = { width: entry("number", { order: 1 }), material: entry("string", { order: 0 }) };

        const output = field.validate(CREATE, value) as Record<string, IField & { order?: number }>;

        expect(output.width.order).toBe(1);
        expect(output.material.order).toBe(0);
        expect(output.width.fieldType).toBe("number");
    });


    it("rejects a non-numeric order", () => {
        const field = makeField();
        const value = { width: entry("number", { order: "first" }) };

        expect(() => field.validate(CREATE, value)).toThrow();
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




    describe("inheritance (add-only)", () => {

        it("rejects an override that changes what the inherited field is", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const prepared = new Map<string, unknown>([[field.path.join("/"), { material: entry("string") }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { material: entry("number") },
            )).toThrow(/differs from the inherited/);
        });


        it("accepts a refinement that only narrows the inherited field", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const inheritedMaterial = entry("reference", { reference: { type: "Content__masterdata__material" } });
            const prepared = new Map<string, unknown>([[field.path.join("/"), { material: inheritedMaterial }]]);

            // Same type, same target — only the selectable set is narrowed.
            const narrowed = entry("reference", {
                reference: { type: "Content__masterdata__material", filter: '{"fields":{"group":{"$eq":"alu"}}}' },
            });

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { material: narrowed },
            )).not.toThrow();
        });


        it("rejects a refinement that points the reference somewhere else", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const prepared = new Map<string, unknown>([[field.path.join("/"), {
                material: entry("reference", { reference: { type: "Content__masterdata__material" } }),
            }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { material: entry("reference", { reference: { type: "Content__masterdata__customers" } }) },
            )).toThrow(/points at/);
        });


        it("rejects an enumeration refinement that adds options", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const prepared = new Map<string, unknown>([[field.path.join("/"), {
                finish: entry("enumeration", { items: { matt: "Matt", gloss: "Gloss" } }),
            }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { finish: entry("enumeration", { items: { matt: "Matt", brushed: "Brushed" } }) },
            )).toThrow(/does not offer/);
        });


        it("accepts an enumeration refinement that drops options", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const prepared = new Map<string, unknown>([[field.path.join("/"), {
                finish: entry("enumeration", { items: { matt: "Matt", gloss: "Gloss" } }),
            }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { finish: entry("enumeration", { items: { matt: "Matt" } }) },
            )).not.toThrow();
        });


        it("rejects making an inherited required field optional", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const required = { ...entry("string"), optional: false };
            const prepared = new Map<string, unknown>([[field.path.join("/"), { width: required }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { width: entry("string") }, // optional: true
            )).toThrow(/optional/);
        });


        it("accepts entries that only add to what is inherited", () => {
            const field = makeField(undefined, { referenceField: "productType", schemaField: "attributes" });
            const prepared = new Map<string, unknown>([[field.path.join("/"), { material: entry("string") }]]);

            expect(() => field.validate(
                { validationMode: ValidationMode.create, prepared },
                { width: entry("number") },
            )).not.toThrow();
        });


        it("resolves nothing to inherit without an inheritFrom declaration", async () => {
            const field = makeField();

            expect(await field.prepare({ values: { _hid: "", productType: "Content__masterdata__productType.6124a5058788c5b5028d3391" } })).toBeUndefined();
        });


        describe("the inherited schema", () => {
            const TYPE_HID = "Content__masterdata__productType.6124a5058788c5b5028d3391";
            const SECRET_HID = "Content__masterdata__secret.6124a5058788c5b5028d3391";
            const INHERITED = { width: entry("number") };
            const productType: IField = {
                type: "field", bundle: BUNDLE, name: "productType", label: "Product type", fieldType: "reference", optional: true,
                reference: { type: "Content__masterdata__productType" },
            };
            const fieldOf = (name: string): IField | undefined => name === "productType" ? productType : undefined;
            const inheriting = () => makeField(undefined, { referenceField: "productType", schemaField: "attributes" });

            /** The content hids the preparation loaded, in order. */
            const loadedHids = (): Array<string> => getByHerpId.mock.calls.map(([id]) => String(id));

            beforeEach(() => {
                getByHerpId.mockReset();
                getByHerpId.mockResolvedValue({ values: { attributes: INHERITED } });
            });

            it("is read from the record the sibling reference stores, never from one of another type", async () => {
                expect(await inheriting().prepare({ values: { _hid: "", productType: SECRET_HID }, fieldOf })).toEqual(INHERITED);
                expect(loadedHids()).toEqual([TYPE_HID]);
            });

            it("is read with system context, also from a record the writer may not read", async () => {
                const readRecord = jest.fn<RecordReader>().mockReturnValue(undefined);

                expect(await inheriting().prepare({ values: { _hid: "", productType: TYPE_HID }, fieldOf, readRecord })).toEqual(INHERITED);
                expect(readRecord).not.toHaveBeenCalled();
                expect(loadedHids()).toEqual([TYPE_HID]);
            });

            it("is not read through a sibling that is no reference", async () => {
                const asText = (name: string): IField | undefined => name === "productType" ? { ...productType, fieldType: "string" } : undefined;

                expect(await inheriting().prepare({ values: { _hid: "", productType: TYPE_HID }, fieldOf: asText })).toBeUndefined();
                expect(await inheriting().prepare({ values: { _hid: "", productType: TYPE_HID } })).toBeUndefined();
                expect(getByHerpId).not.toHaveBeenCalled();
            });
        });
    });


    describe("update", () => {

        const UPDATE = { validationMode: ValidationMode.update };

        it("persists a deleted entry — the payload replaces the stored map", () => {
            // The widget always sends the FULL remaining map; merging the stored
            // value back in would resurrect exactly what the author deleted.
            const field = makeField();
            const before = { width: entry("number"), material: entry("string") };

            const output = field.validate(UPDATE, { width: entry("number") }, before) as Record<string, IField>;

            expect(Object.keys(output)).toEqual(["width"]);
        });


        it("persists a removed sub-key of an entry", () => {
            const field = makeField();
            const before = { width: entry("number", { options: { min: 0, max: 100 } }) };

            const output = field.validate(UPDATE, { width: entry("number", { options: { min: 0 } }) }, before) as Record<string, IField>;

            expect((output.width as { options?: { max?: number } }).options?.max).toBeUndefined();
        });


        it("never mutates the stored value it was given", () => {
            // `valueBeforeUpdate` is the caller's loaded record — the update
            // event builds its before-snapshot from it AFTER the build.
            const field = makeField();
            const before = { width: entry("number"), material: entry("string") };
            const beforeSnapshot = JSON.parse(JSON.stringify(before));

            field.validate(UPDATE, { width: entry("number") }, before);

            expect(before).toEqual(beforeSnapshot);
        });
    });


    it("rejects a null entry as a validation error, not a crash", () => {
        const field = makeField();

        expect(() => field.validate(CREATE, { broken: null })).toThrow(/not a field definition/);
    });


    // Joi's own errors carry their text in the detail, not in its context: the entry's message
    // read "undefined for field [printFile.assetType]".
    it("names the setting an entry lacks", () => {
        const field = makeField();

        expect(() => field.validate(CREATE, { printFile: entry("asset") })).toThrow(/"Asset type" is required/);
        expect(() => field.validate(CREATE, { printFile: entry("asset", { assetType: "AssetType.6b0000000000000000000121" }) })).not.toThrow();
    });


    // `feature` is a key of a field configuration in the tree: it names the feature of its bundle
    // the field belongs to. An entry is written on a record and belongs to no feature. So an entry
    // does not take the key, with any value, as before the field configuration knew it.
    describe("the key feature of a field configuration", () => {
        const refused = '"feature" is not allowed for field [width.feature] in schema attributes';
        const UPDATE = { validationMode: ValidationMode.update };

        it.each<[string, string | null]>([
            ["a Feature hid", "Feature.6b0c9dc4af1ef5ae44d841aa"],
            ["a name", "tracking"],
            ["null", null],
            ["an empty text", ""],
        ])("is refused in an entry that holds %s, on a create and on an update", (_title, feature) => {
            const field = makeField();
            const value = { width: entry("number", { feature }) };

            expect(() => field.validate(CREATE, value)).toThrow(refused);
            expect(() => field.validate(UPDATE, value, { width: entry("number") })).toThrow(refused);
        });

        it("is refused like any key an entry does not know: a required-type error at the path of the key", () => {
            const field = makeField();
            let error: unknown;
            try {
                field.validate(CREATE, { width: entry("number", { feature: "Feature.6b0c9dc4af1ef5ae44d841aa", order: 2 }) });
            } catch (e) {
                error = e;
            }

            expect(error).toBeInstanceOf(ValidationError);
            expect(error).toMatchObject({ path: ["width", "feature"], type: ValidationErrorType.required, schemaName: "attributes" });
        });

        it("comes after a wrong setting of the entry, which is named first", () => {
            const field = makeField();

            expect(() => field.validate(CREATE, { width: entry("number", { label: 5, feature: "Feature.6b0c9dc4af1ef5ae44d841aa" }) }))
                .toThrow('"Label" must be a string for field [width.label] in schema attributes');
        });

        it("leaves an entry without the key as it is", () => {
            const field = makeField();

            // With its hid, so the build has nothing to add.
            const width = entry("number", { _hid: "Field__number.6b0cf60a442e1a6c541793fd", order: 1 });

            const output = field.validate(CREATE, { width }) as Record<string, Record<string, unknown>>;

            expect(output.width).toEqual(width);
            expect("feature" in output.width).toBe(false);
        });
    });


    describe("embedded widgets", () => {

        const inputWidget = (configuration?: Record<string, unknown>) => ({
            _hid: "FieldWidget.60225c7f7b6d3248e45a5f01",
            type: "fieldWidget",
            name: "notesInput",
            label: "Notes Input",
            widgetType: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7",
            ...(configuration ? { configuration } : {}),
        });

        it("accepts an embedded widget instance and stores it on the entry", () => {
            const field = makeField();
            const widget = inputWidget({ rows: 4 });

            const output = field.validate(
                CREATE,
                { notes: entry("string", { defaultInputWidget: widget }) },
            ) as Record<string, IField>;

            expect((output.notes as { defaultInputWidget?: unknown }).defaultInputWidget).toEqual(widget);
        });


        it("carries embedded widgets on list items and group members", () => {
            const field = makeField();
            const widget = inputWidget();

            const output = field.validate(CREATE, {
                sizes: entry("multiple", { items: entry("number", { defaultInputWidget: widget }) }),
                jobs: entry("multiple", {
                    items: entry("document", {
                        fields: { amount: entry("number", { defaultInputWidget: widget }) },
                    }),
                }),
            }) as Record<string, IField>;

            expect(((output.sizes as { items?: { defaultInputWidget?: unknown } }).items)?.defaultInputWidget).toEqual(widget);
            const jobFields = ((output.jobs as { items?: { fields?: Record<string, { defaultInputWidget?: unknown }> } }).items)?.fields;
            expect(jobFields?.amount?.defaultInputWidget).toEqual(widget);
        });


        it("rejects an embedded widget without a widgetType", () => {
            const field = makeField();
            const broken = { configuration: { rows: 4 } };

            expect(() => field.validate(
                CREATE,
                { notes: entry("string", { defaultInputWidget: broken }) },
            )).toThrow(/Widget Type/);
        });


        it("keeps accepting a plain FieldWidget hid string", () => {
            const field = makeField();

            const output = field.validate(
                CREATE,
                { notes: entry("string", { defaultInputWidget: "FieldWidget.60225c7f7b6d3248e45a5f02" }) },
            ) as Record<string, IField>;

            expect((output.notes as { defaultInputWidget?: unknown }).defaultInputWidget).toBe("FieldWidget.60225c7f7b6d3248e45a5f02");
        });
    });

});
