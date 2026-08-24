import { jest } from '@jest/globals';
import type { ISchema as ISchemaBase, IValues as IValuesBase } from "herp-types";
import type { PreparedFieldValues } from "../../schemas/ISchema.js";
import type { IPreparedDynamicSchema } from "./FieldDynamicDocumentValues.js";

const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();

jest.unstable_mockModule('../../content/ContentService.js', () => ({
    default: { getInstance: () => ({ getByHerpId }) },
}));

const { default: FieldDynamicDocumentValues } = await import("./FieldDynamicDocumentValues.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const PRODUCT_HID = "Content__masterdata__product.6124a5058788c5b5028d3391";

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

    beforeEach(() => getByHerpId.mockReset());

    describe("validate", () => {

        it("validates values against the schema resolved for it", () => {
            const field = makeField();
            const output = field.validate(
                { validationMode: CREATE, prepared: preparedFor(field) },
                { width: 500, material: "Alu" },
            ) as Record<string, unknown>;

            expect(output).toEqual({ width: 500, material: "Alu" });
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

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID } });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            expect(prepared?.cacheKey).toContain("2026-08-20T10:00:00");
        });


        it("falls back to the value before the update when the payload omits the reference", async () => {
            getByHerpId.mockResolvedValue({ values: { attributes: PRODUCT_SCHEMA } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", width: 1 }, valuesBefore: { _hid: "", product: PRODUCT_HID } });

            expect(prepared?.sourceHid).toBe(PRODUCT_HID);
        });


        it("resolves nothing without a reference", async () => {
            const field = makeField();

            expect(await field.prepare({ values: { _hid: "" } })).toBeUndefined();
            expect(getByHerpId).not.toHaveBeenCalled();
        });


        it("resolves an empty schema when the source defines nothing — a source with no attributes is not a missing source", async () => {
            getByHerpId.mockResolvedValue({ values: { title: "no schema here" } });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID } });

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
                : {
                    values: { productType: TYPE_HID, updatedAt: new Date("2026-08-21T08:00:00Z") },
                    schema: { fields: { attributes: { inheritFrom: { referenceField: "productType", schemaField: "attributes" } } } },
                });
            const field = makeField();

            const prepared = await field.prepare({ values: { _hid: "", product: PRODUCT_HID } });

            expect(prepared?.schema).toEqual(PRODUCT_SCHEMA);
            // Both revisions: the effective schema changes when either side does.
            expect(prepared?.cacheKey).toContain("2026-08-21T08:00:00");
            expect(prepared?.cacheKey).toContain("2026-08-21T09:00:00");
        });
    });
});
