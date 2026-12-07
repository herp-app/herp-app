import { jest } from '@jest/globals';
import type { ISchema as ISchemaBase, IValues as IValuesBase } from "herp-types";
import type { ISchema as ISchemaApi, PreparedFieldValues, RecordReader } from "../../schemas/ISchema.js";
import type { IValues } from "../BaseCollection.js";
import type { IField } from "../Field.js";
import type { IPreparedDynamicSchema } from "./FieldDynamicDocumentValues.js";

/**
 * @file Tests of the values half of a dynamic document: validation against the schema resolved for
 * it, the preparation pass that resolves that schema (and what it inherits) from the record the
 * sibling reference stores, at its declared type and with system context (so no stored
 * entry is lost to a writer who may not read the source), the writer's reader, the write's kind and
 * the values of the whole record handed on to the runtime schema's own preparations, and values
 * fields nested in containers.
 */

const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();
// Used by preparable RUNTIME-schema entries (FieldVocabulary loads its terms
// by name through a filtered list read).
const get = jest.fn<(bundle: string, entity: string, options: unknown) => Promise<unknown>>();
const getContentSchemaByName = jest.fn(() => ({ name: "Content__system__vocabularies" }));

jest.unstable_mockModule('../../content/ContentService.js', () => ({
    default: { getInstance: () => ({ getByHerpId, get, getContentSchemaByName }) },
}));

jest.unstable_mockModule('../../filters/FilterService.js', () => ({
    default: { getInstance: () => ({ getFilterSchema: () => ({ build: (mask: unknown) => ({ values: mask }) }) }) },
}));

const { default: FieldDynamicDocumentValues } = await import("./FieldDynamicDocumentValues.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const PRODUCT_HID = "Content__masterdata__product.6124a5058788c5b5028d3391";
/** A record of another type carrying the product's id. */
const SECRET_HID = "Content__masterdata__secret.6124a5058788c5b5028d3391";

/** The sibling the values field takes its schema source from: a reference to products. */
const PRODUCT_REFERENCE: IField = {
    type: "field", bundle: BUNDLE, name: "product", label: "Product", fieldType: "reference", optional: true,
    reference: { type: "Content__masterdata__product" },
};
/** The fields of the level the values field sits on, as Schema.prepare hands them. */
const fieldOf = (name: string): IField | undefined => name === "product" ? PRODUCT_REFERENCE : undefined;

function makeField(options?: Record<string, unknown>, optional = true) {
    return new FieldDynamicDocumentValues({
        _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf776",
        type: "field",
        bundle: BUNDLE,
        name: "attributeValues",
        label: "Attributes",
        fieldType: "dynamicDocumentValues",
        optional,
        schemaSource: { referenceField: "product", schemaField: "attributes" },
        ...(options ? { options } : {}),
    });
}

/**
 * A product as ContentService loads it: its values, and a schema whose `attributes` inherits from the
 * product type its `productType` reference names.
 */
function productInheriting(values: IValues) {
    const productType: IField = { ...PRODUCT_REFERENCE, name: "productType", reference: { type: "Content__masterdata__productType" } };
    return {
        values,
        schema: { fields: {
            attributes: { inheritFrom: { referenceField: "productType", schemaField: "attributes" } },
            productType: { getDefinition: () => productType },
        } },
    };
}

/** The schema a product would carry — a scalar plus a reference. */
const PRODUCT_SCHEMA: ISchemaBase = {
    width: { type: "field", bundle: BUNDLE, name: "width", label: "Width", fieldType: "number" },
    material: { type: "field", bundle: BUNDLE, name: "material", label: "Material", fieldType: "string", optional: true },
} as unknown as ISchemaBase;

function preparedFor(field: { path: string[] }, schema: ISchemaBase = PRODUCT_SCHEMA): PreparedFieldValues {
    const prepared: PreparedFieldValues = new Map();
    const entry: IPreparedDynamicSchema = { sourceHid: PRODUCT_HID, cacheKey: `${PRODUCT_HID}:rev1`, schema };
    prepared.set(field.path.join("/"), entry);
    return prepared;
}

const CREATE = ValidationMode.create;

describe("FieldDynamicDocumentValues", () => {

    beforeEach(() => {
        getByHerpId.mockReset();
        get.mockReset();
    });

    describe("validate", () => {

        it("validates values against the schema resolved for it", () => {
            const field = makeField();
            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                { width: 500, material: "Alu" },
            ) as Record<string, unknown>;

            expect(output).toEqual({ width: 500, material: "Alu" });
        });


        it("validates against a schema whose entries embed widget instances", () => {
            // Record-authored entries may carry their widget embedded (see
            // dynamicDocumentEmbeddedWidgets) — the runtime schema build must
            // strip them, not choke on the object shape.
            const field = makeField();
            const widget = {
                _hid: "FieldWidget.60225c7f7b6d3248e45a5f01",
                type: "fieldWidget",
                widgetType: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7",
                configuration: { rows: 4 },
            };
            const schema = {
                notes: { type: "field", bundle: BUNDLE, name: "notes", label: "Notes", fieldType: "string", optional: true, defaultInputWidget: widget },
                sizes: {
                    type: "field", bundle: BUNDLE, name: "sizes", label: "Sizes", fieldType: "multiple", optional: true,
                    items: { type: "field", bundle: BUNDLE, name: "size", label: "Size", fieldType: "number", defaultInputWidget: widget },
                },
            } as unknown as ISchemaBase;

            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field, schema) },
                { notes: "matt", sizes: [500, 750] },
            ) as Record<string, unknown>;

            expect(output).toEqual({ notes: "matt", sizes: [500, 750] });
        });


        it("rejects a value the resolved schema does not allow", () => {
            const field = makeField();

            expect(() => field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                { width: "not a number" },
            )).toThrow();
        });


        it("enforces the schema's required entries", () => {
            const field = makeField();

            // `width` is required by the product schema
            expect(() => field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                { material: "Alu" },
            )).toThrow();
        });


        it("accepts a subset when the field is partial", () => {
            const field = makeField({ partial: true });

            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                { material: "Alu" },
            ) as Record<string, unknown>;

            expect(output).toEqual({ material: "Alu" });
        });


        it("refuses to author values without a resolved schema", () => {
            const field = makeField();

            expect(() => field.validate({ validationMode: CREATE }, { width: 500 }))
                .toThrow(/No schema could be resolved/);
        });


        it("stays tolerant on read — stored values pass through unresolved", () => {
            const field = makeField();
            const stored = { width: 500, goneFromSchema: "kept" };

            const output = field.validate({ validationMode: ValidationMode.saveLoad }, stored);

            expect(output).toEqual(stored);
        });


        it("keeps reference values as plain hid strings", () => {
            const field = makeField();
            const schema = {
                printFile: { type: "field", bundle: BUNDLE, name: "printFile", label: "Print file", fieldType: "reference", reference: { type: "Content__system__assets" } },
            } as unknown as ISchemaBase;
            const assetHid = "Content__system__assets.6124a5058788c5b5028d3391";

            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field, schema) },
                { printFile: assetHid },
            ) as Record<string, unknown>;

            expect(String(output.printFile)).toBe(assetHid);
        });


        it("treats an empty value as no value", () => {
            const field = makeField();

            expect(field.validate({ validationMode: CREATE, prepared: preparedFor(field) }, {})).toBeUndefined();
        });


        it("requires a value when the field is not optional", () => {
            const field = makeField(undefined, false);

            expect(() => field.validate({ validationMode: CREATE, prepared: preparedFor(field) }, undefined))
                .toThrow(/required/);
        });


        it("demands nothing when the resolved schema requires nothing", () => {
            // A source without attributes (or with only optional ones) leaves a
            // required values field with nothing to ask for — an empty value is
            // then complete, not missing.
            const field = makeField(undefined, false);
            const allOptional = {
                material: { type: "field", bundle: BUNDLE, name: "material", label: "Material", fieldType: "string", optional: true },
            } as unknown as ISchemaBase;

            expect(field.validate({ validationMode: CREATE, prepared: preparedFor(field, {}) }, undefined)).toBeUndefined();
            expect(field.validate({ validationMode: CREATE, prepared: preparedFor(field, allOptional) }, undefined)).toBeUndefined();
        });


        it("leaves the empty-reference case to the reference field's own required-ness", () => {
            // No prepared schema means no source: the value CANNOT exist, so the
            // reference field (not this one) is the right place to complain.
            const field = makeField(undefined, false);

            expect(field.validate({ validationMode: CREATE }, undefined)).toBeUndefined();
        });


        it("enforces required on CREATE only — a legacy record stays updatable", () => {
            // A record written before the field became required carries no value;
            // an update (or the soft delete built on it) must not fail on that.
            const field = makeField(undefined, false);

            expect(field.validate(
                { validationMode: ValidationMode.update, prepared: preparedFor(field) },
                undefined,
                undefined,
            )).toBeUndefined();
        });


        it("stamps sub-schema errors with the field's own path", () => {
            const field = makeField();
            field.setPath(["attributeValues"]);

            try {
                field.validate({ validationMode: CREATE, prepared: preparedFor(field) }, { width: "not a number" });
                throw new Error("expected a ValidationError");
            } catch (error) {
                expect((error as { path: Array<string> }).path).toEqual(["attributeValues", "width"]);
            }
        });


        it("applies a configured default on create and validates it like a value", () => {
            const field = new FieldDynamicDocumentValues({
                _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf776",
                type: "field",
                bundle: BUNDLE,
                name: "attributeValues",
                label: "Attributes",
                fieldType: "dynamicDocumentValues",
                optional: true,
                schemaSource: { referenceField: "product", schemaField: "attributes" },
                // As a yml default arrives: a plain value map, no _hid.
                defaultValue: { width: 500 } as unknown as IValuesBase,
            });

            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                undefined,
            ) as Record<string, unknown>;

            expect(output).toEqual({ width: 500 });
        });


        it("builds the runtime sub-schema once per cache and again when the revision changes", async () => {
            const { default: SchemaCache } = await import("../../schemas/SchemaCache.js");
            const field = makeField();
            const schemaCache = new SchemaCache();
            const setSchema = jest.spyOn(schemaCache, "setSchema");

            field.validate({ validationMode: CREATE, prepared: preparedFor(field), schemaCache }, { width: 1 });
            field.validate({ validationMode: CREATE, prepared: preparedFor(field), schemaCache }, { width: 2 });
            expect(setSchema).toHaveBeenCalledTimes(1);

            // A new source revision means a new cache key — the schema rebuilds.
            const nextRevision: PreparedFieldValues = new Map([[field.path.join("/"), {
                sourceHid: PRODUCT_HID, cacheKey: `${PRODUCT_HID}:rev2`, schema: PRODUCT_SCHEMA,
            }]]);
            field.validate({ validationMode: CREATE, prepared: nextRevision, schemaCache }, { width: 3 });
            expect(setSchema).toHaveBeenCalledTimes(2);
        });
    });


    describe("prepare", () => {

        it("reads the schema from the referenced record", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA, updatedAt: new Date("2026-08-20T10:00:00Z") } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(prepared?.cacheKey).toContain("2026-08-20T10:00:00");
        });


        it("falls back to the value before the update when the payload omits the reference", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", width: 1 }, valuesBefore: { _hid: "", product: PRODUCT_HID }, fieldOf });

            expect(prepared?.sourceHid).toBe(PRODUCT_HID);
        });


        it("resolves nothing without a reference", async () => {
            const field = makeField();

            expect(await field.prepare({ values: { _hid: "" }, fieldOf })).toBeUndefined();
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it("resolves an empty schema when the source defines nothing — a source with no attributes is not a missing source", async () => {
            getByHerpId.mockResolvedValue({ values: { title: "no schema here" } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf });

            // Not `undefined`: that would make validate report "no schema could
            // be resolved" and block the write on a correctly configured record.
            expect(prepared?.schema).toEqual({});
            expect(prepared?.sourceHid).toBe(PRODUCT_HID);
        });


        it("composes the inherited schema when the source defines nothing of its own", async () => {
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            // Exactly the observed case: the product carries the reference and
            // the inheritance declaration, every attribute comes from its type.
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: PRODUCT_SCHEMA, updatedAt: new Date("2026-08-21T09:00:00Z") } }
                : productInheriting({ productType: TYPE_HID, updatedAt: new Date("2026-08-21T08:00:00Z") }));
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            // Both revisions: the effective schema changes when either side does.
            expect(prepared?.cacheKey).toContain("2026-08-21T08:00:00");
            expect(prepared?.cacheKey).toContain("2026-08-21T09:00:00");
        });


        it("reads the schema from the record the sibling reference stores, never from one of another type", async () => {
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === PRODUCT_HID
                ? { values: { attributes: PRODUCT_SCHEMA } }
                : { values: { attributes: { secret: PRODUCT_SCHEMA.width } } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: SECRET_HID }, fieldOf });

            expect(prepared?.sourceHid).toBe(PRODUCT_HID);
            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(getByHerpId.mock.calls.map(([id]) => String(id))).toEqual([PRODUCT_HID]);
        });


        it("reads nothing through a sibling that is no reference", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const field = makeField();
            const asText = (name: string): IField | undefined => name === "product" ? { ...PRODUCT_REFERENCE, fieldType: "string" } : undefined;

            expect(await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf: asText })).toBeUndefined();
            expect(await field.prepare({ values: { _hid: "", product: PRODUCT_HID } })).toBeUndefined();
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it("reads the source with system context, not as the writer reads it, so the record keeps its schema", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const readRecord = jest.fn<RecordReader>().mockReturnValue(undefined);
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf, readRecord });

            expect(prepared?.sourceHid).toBe(PRODUCT_HID);
            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(readRecord).not.toHaveBeenCalled();
        });


        it("reads the source's schema field also when the writer's role hides it", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA, title: "visible" } });
            const readRecord: RecordReader = (_hid, values) => ({ title: values.title });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf, readRecord });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
        });


        it("inherits from a parent the writer may not read", async () => {
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            const OWN = { material: PRODUCT_SCHEMA.material } as unknown as ISchemaBase;
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: { width: PRODUCT_SCHEMA.width } } }
                : productInheriting({ productType: TYPE_HID, attributes: OWN }));
            const readRecord = jest.fn<RecordReader>().mockReturnValue(undefined);
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf, readRecord });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(getByHerpId.mock.calls.map(([id]) => String(id))).toEqual([PRODUCT_HID, TYPE_HID]);
            expect(readRecord).not.toHaveBeenCalled();
        });


        it("keeps the stored entries of a parent the writer may not read when an update rebuilds the record", async () => {
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            const OWN = { material: PRODUCT_SCHEMA.material } as unknown as ISchemaBase;
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: { width: PRODUCT_SCHEMA.width } } }
                : productInheriting({ productType: TYPE_HID, attributes: OWN }));
            const nobody: RecordReader = () => undefined;
            const field = makeField();
            field.setPath(["attributeValues"]);
            const storedValues = { width: 4, material: "oak" };

            // The update's pass, then ContentService.update's rebuild of the merged record (create mode).
            const prepared = await field.prepare({ values: { _hid: "", title: "edited" }, valuesBefore: { _hid: "", product: PRODUCT_HID, attributeValues: storedValues }, fieldOf, readRecord: nobody });
            const map: PreparedFieldValues = new Map([["attributeValues", prepared as IPreparedDynamicSchema]]);

            expect(field.validate({ validationMode: ValidationMode.update, prepared: map }, undefined, storedValues)).toEqual(storedValues);
            expect(field.validate({ validationMode: CREATE, prepared: map }, storedValues)).toEqual(storedValues);
        });


        it("follows the source's inheritance only through its own reference field, at the hid it stores", async () => {
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            const SECRET_TYPE_HID = "Content__masterdata__secret.6a87de9e9c7ea2fdc9a2381b";
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: PRODUCT_SCHEMA } }
                : productInheriting({ productType: SECRET_TYPE_HID }));
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(getByHerpId.mock.calls.map(([id]) => String(id))).toEqual([PRODUCT_HID, TYPE_HID]);
        });


        it("hands the writer's reader and a write to a stored record on to the runtime schema's own preparations", async () => {
            const { default: Schema } = await import("../../schemas/Schema.js");
            const prepareSpy = jest.spyOn(Schema.prototype, "prepare");
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const readRecord: RecordReader = (_hid, values) => values;
            const field = makeField();
            field.setPath(["attributeValues"]);

            await field.prepare({ values: { _hid: "", product: PRODUCT_HID, attributeValues: { width: 1 } }, fieldOf, readRecord, existingRecord: true });
            expect(prepareSpy).toHaveBeenCalledWith({ width: 1 }, undefined, expect.objectContaining({ readRecord, existingRecord: true }));

            // The inheritance branch too, which also draws the runtime entries' counters.
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: PRODUCT_SCHEMA } }
                : productInheriting({ productType: TYPE_HID }));
            prepareSpy.mockClear();
            await field.prepare({ values: { _hid: "", product: PRODUCT_HID, attributeValues: { width: 1 } }, fieldOf, readRecord, allocateCounters: true, existingRecord: true });
            expect(prepareSpy).toHaveBeenCalledWith({ width: 1 }, undefined, { allocateCounters: true, readRecord, existingRecord: true });
            prepareSpy.mockRestore();
        });

        // A runtime entry that needs the record (a dateRange takes the zone of the record's tenant)
        // must see the whole record, not only the values of the dynamic document.
        it("hands the values of the whole record on to the runtime schema's own preparations", async () => {
            const { default: Schema } = await import("../../schemas/Schema.js");
            const prepareSpy = jest.spyOn(Schema.prototype, "prepare");
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const field = makeField();
            field.setPath(["attributeValues"]);
            const rootValues = { _hid: "", tenant: "Content__system__tenants.6b0602809423629940d313c7" };
            const rootValuesBefore = { _hid: "", tenant: "Content__system__tenants.6b0602804b031925167bfd61" };

            await field.prepare({ values: { _hid: "", product: PRODUCT_HID, attributeValues: { width: 1 } }, fieldOf, rootValues, rootValuesBefore });
            expect(prepareSpy).toHaveBeenCalledWith({ width: 1 }, undefined, expect.objectContaining({ rootValues, rootValuesBefore }));

            // The inheritance branch too
            const TYPE_HID = "Content__masterdata__productType.6a87de9e9c7ea2fdc9a2381b";
            getByHerpId.mockImplementation(async (id: unknown) => String(id) === TYPE_HID
                ? { values: { attributes: PRODUCT_SCHEMA } }
                : productInheriting({ productType: TYPE_HID }));
            prepareSpy.mockClear();
            await field.prepare({ values: { _hid: "", product: PRODUCT_HID, attributeValues: { width: 1 } }, fieldOf, rootValues, rootValuesBefore });
            expect(prepareSpy).toHaveBeenCalledWith({ width: 1 }, undefined, expect.objectContaining({ rootValues, rootValuesBefore }));
            prepareSpy.mockRestore();
        });
    });


    describe("nested in containers", () => {

        const productReference = {
            _hid: "Field__reference.60225da27a5b7d4bff0bf001",
            type: "field", bundle: BUNDLE, name: "product", label: "Product",
            fieldType: "reference", optional: true,
            reference: { type: "Content__masterdata__product" },
        };
        const valuesField = {
            _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf776",
            type: "field", bundle: BUNDLE, name: "attributeValues", label: "Attributes",
            fieldType: "dynamicDocumentValues", optional: true,
            options: { partial: true },
            schemaSource: { referenceField: "product", schemaField: "attributes" },
        };

        function mockSourceRecord() {
            getByHerpId.mockResolvedValue({
                values: { attributes: PRODUCT_SCHEMA, updatedAt: new Date("2026-08-24T10:00:00Z") },
            });
        }

        async function makeSchema(definition: Record<string, unknown>) {
            const { default: Schema } = await import("../../schemas/Schema.js");
            return new Schema("NestedPreparation", { generateHid: false }).load(definition as unknown as ISchemaApi);
        }

        it("prepares and validates a values field inside a repeatable container", async () => {
            mockSourceRecord();
            const schema = await makeSchema({
                positions: {
                    _hid: "Field__multiple.60225da27a5b7d4bff0bf100", type: "field", bundle: BUNDLE,
                    name: "positions", label: "Positions", fieldType: "multiple", optional: true,
                    items: {
                        _hid: "Field__document.60225da27a5b7d4bff0bf101", type: "field", bundle: BUNDLE,
                        name: "position", label: "Position", fieldType: "document",
                        fields: { product: productReference, attributeValues: valuesField },
                    },
                },
            });

            const data = { _hid: "", positions: [
                { product: PRODUCT_HID, attributeValues: { width: 11 } },
                { product: PRODUCT_HID, attributeValues: { material: "Alu" } },
            ] } as unknown as IValues;

            const prepared = await schema.prepare(data);
            expect(prepared.has("positions/0/attributeValues")).toBe(true);
            expect(prepared.has("positions/1/attributeValues")).toBe(true);

            const built = schema.build(data, undefined, { validationMode: ValidationMode.create, prepared });
            const positions = built.values.positions as Array<{ attributeValues: Record<string, unknown> }>;
            expect(positions[0].attributeValues).toEqual({ width: 11 });
            expect(positions[1].attributeValues).toEqual({ material: "Alu" });
        });

        it("stamps a nested validation error with the full entry path", async () => {
            mockSourceRecord();
            const schema = await makeSchema({
                positions: {
                    _hid: "Field__multiple.60225da27a5b7d4bff0bf100", type: "field", bundle: BUNDLE,
                    name: "positions", label: "Positions", fieldType: "multiple", optional: true,
                    items: {
                        _hid: "Field__document.60225da27a5b7d4bff0bf101", type: "field", bundle: BUNDLE,
                        name: "position", label: "Position", fieldType: "document",
                        fields: { product: productReference, attributeValues: valuesField },
                    },
                },
            });
            const data = { _hid: "", positions: [{ product: PRODUCT_HID, attributeValues: { width: "not a number" } }] } as unknown as IValues;
            const prepared = await schema.prepare(data);

            try {
                schema.build(data, undefined, { validationMode: ValidationMode.create, prepared });
                throw new Error("expected a ValidationError");
            } catch (error) {
                expect((error as { path: Array<string> }).path).toEqual(["positions", "0", "attributeValues", "width"]);
            }
        });

        it("prepares through the block chain an inquiry position uses", async () => {
            // multiple → document → block → document → values: the exact shape of
            // embedded inquiry positions.
            mockSourceRecord();
            const schema = await makeSchema({
                positions: {
                    _hid: "Field__multiple.60225da27a5b7d4bff0bf200", type: "field", bundle: BUNDLE,
                    name: "positions", label: "Positions", fieldType: "multiple", optional: true,
                    items: {
                        _hid: "Field__document.60225da27a5b7d4bff0bf201", type: "field", bundle: BUNDLE,
                        name: "position", label: "Position", fieldType: "document",
                        fields: {
                            product: {
                                _hid: "Field__block.60225da27a5b7d4bff0bf202", type: "field", bundle: BUNDLE,
                                name: "productBlock", label: "Product", fieldType: "block", optional: true,
                                fields: {
                                    existingProduct: {
                                        _hid: "Field__document.60225da27a5b7d4bff0bf203", type: "field", bundle: BUNDLE,
                                        name: "existingProduct", label: "Existing Product", fieldType: "document",
                                        fields: { product: productReference, attributeValues: valuesField },
                                    },
                                },
                            },
                        },
                    },
                },
            });

            const data = { _hid: "", positions: [
                { product: { existingProduct: { product: PRODUCT_HID, attributeValues: { width: 7 } } } },
            ] } as unknown as IValues;

            const prepared = await schema.prepare(data);
            expect(prepared.has("positions/0/product/existingProduct/attributeValues")).toBe(true);

            const built = schema.build(data, undefined, { validationMode: ValidationMode.create, prepared });
            const positions = built.values.positions as Array<{ product: { existingProduct: { attributeValues: Record<string, unknown> } } }>;
            expect(positions[0].product.existingProduct.attributeValues).toEqual({ width: 7 });
        });

        it("skips subtrees without values on either side", async () => {
            const schema = await makeSchema({
                positions: {
                    _hid: "Field__multiple.60225da27a5b7d4bff0bf100", type: "field", bundle: BUNDLE,
                    name: "positions", label: "Positions", fieldType: "multiple", optional: true,
                    items: {
                        _hid: "Field__document.60225da27a5b7d4bff0bf101", type: "field", bundle: BUNDLE,
                        name: "position", label: "Position", fieldType: "document",
                        fields: { product: productReference, attributeValues: valuesField },
                    },
                },
            });

            const prepared = await schema.prepare({ _hid: "" } as unknown as IValues);

            expect(prepared.size).toBe(0);
            expect(getByHerpId).not.toHaveBeenCalled();
        });

        it("enforces a vocabulary attribute's allowed subset inside the runtime schema", () => {
            // The subset is config-level — it holds with no terms resolved at all.
            const field = makeField({ partial: true });
            const schema = {
                colour: {
                    type: "field", bundle: BUNDLE, name: "colour", label: "Colour",
                    fieldType: "vocabulary", vocabulary: "colours", optional: true,
                    options: { allowedTerms: ["signalRed"] },
                },
            } as unknown as ISchemaBase;

            expect(field.validate(
                { validationMode: CREATE, prepared: preparedFor(field, schema) },
                { colour: "signalRed" },
            )).toEqual({ colour: "signalRed" });
            expect(() => field.validate(
                { validationMode: CREATE, prepared: preparedFor(field, schema) },
                { colour: "neonPink" },
            )).toThrow(/not offered/);
        });


        it("prepares the runtime schema's own fields — a vocabulary attribute gets its terms checked", async () => {
            const VOCAB_SCHEMA = {
                colour: {
                    type: "field", bundle: BUNDLE, name: "colour", label: "Colour",
                    fieldType: "vocabulary", vocabulary: "colours", optional: true,
                },
            } as unknown as ISchemaBase;
            getByHerpId.mockResolvedValue({
                values: { attributes: VOCAB_SCHEMA, updatedAt: new Date("2026-08-24T12:00:00Z") },
            });
            get.mockResolvedValue({ data: [{ values: { terms: { signalRed: { label: "Signal red", active: true } } } }] });

            const field = makeField();
            field.setPath(["attributeValues"]);

            const prepared = await field.prepare({
                values: { _hid: "", product: PRODUCT_HID, attributeValues: { colour: "neonPink" } },
                fieldOf,
            });

            expect(prepared?.prepared?.has("attributeValues/colour")).toBe(true);

            const outerPrepared: PreparedFieldValues = new Map([[field.path.join("/"), prepared]]);
            expect(() => field.validate(
                { validationMode: CREATE, prepared: outerPrepared },
                { colour: "neonPink" },
            )).toThrow(/not a value of the vocabulary/);
            expect(field.validate(
                { validationMode: CREATE, prepared: outerPrepared },
                { colour: "signalRed" },
            )).toEqual({ colour: "signalRed" });
        });


        it("skips the runtime preparation when the field carries no value", async () => {
            getByHerpId.mockResolvedValue({
                values: {
                    attributes: {
                        colour: { type: "field", bundle: BUNDLE, name: "colour", label: "Colour", fieldType: "vocabulary", vocabulary: "colours", optional: true },
                    },
                    updatedAt: new Date("2026-08-24T12:00:00Z"),
                },
            });

            const field = makeField();
            field.setPath(["attributeValues"]);

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID }, fieldOf });

            expect(prepared?.prepared).toBeUndefined();
            expect(get).not.toHaveBeenCalled();
        });


        it("falls back to the before-values of an entry on update", async () => {
            mockSourceRecord();
            const schema = await makeSchema({
                positions: {
                    _hid: "Field__multiple.60225da27a5b7d4bff0bf100", type: "field", bundle: BUNDLE,
                    name: "positions", label: "Positions", fieldType: "multiple", optional: true,
                    items: {
                        _hid: "Field__document.60225da27a5b7d4bff0bf101", type: "field", bundle: BUNDLE,
                        name: "position", label: "Position", fieldType: "document",
                        fields: { product: productReference, attributeValues: valuesField },
                    },
                },
            });

            const prepared = await schema.prepare(
                { _hid: "", positions: [{ attributeValues: { width: 12 } }] } as unknown as IValues,
                { _hid: "", positions: [{ product: PRODUCT_HID }] } as unknown as IValues,
            );

            expect(prepared.has("positions/0/attributeValues")).toBe(true);
        });
    });
});
