import { jest } from '@jest/globals';
import type { ISchema } from "../schemas/ISchema.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Entity definitions the mocked ContentService serves. */
const definitions: Record<string, Record<string, unknown>> = {
    "ordermanagement/orderPosition": {
        product: { type: "field", bundle: BUNDLE, name: "product", label: "Product", fieldType: "reference", reference: { type: "Content__masterdata__product" } },
        variationValues: {
            type: "field", bundle: BUNDLE, name: "variationValues", label: "Variation",
            fieldType: "dynamicDocumentValues",
            schemaSource: { referenceField: "product", schemaField: "variationAttributes" },
        },
    },
    "masterdata/product": {
        productType: { type: "field", bundle: BUNDLE, name: "productType", label: "Type", fieldType: "reference", reference: { type: "Content__masterdata__productType" } },
        variationAttributes: {
            type: "field", bundle: BUNDLE, name: "variationAttributes", label: "Variation",
            fieldType: "dynamicDocumentSchema",
            inheritFrom: { referenceField: "productType", schemaField: "variationAttributes" },
        },
    },
};

const typeRecords = [
    { values: { variationAttributes: {
        width: { type: "field", bundle: BUNDLE, name: "width", label: "Width", fieldType: "number" },
        color: { type: "field", bundle: BUNDLE, name: "color", label: "Colour", fieldType: "vocabulary", vocabulary: "colours" },
        depth: { type: "field", bundle: BUNDLE, name: "depth", label: "Depth", fieldType: "number" },
        printJobs: {
            type: "field", bundle: BUNDLE, name: "printJobs", label: "Print jobs", fieldType: "multiple",
            items: { type: "field", bundle: BUNDLE, name: "printJob", label: "Print job", fieldType: "document", fields: {
                placement: { type: "field", bundle: BUNDLE, name: "placement", label: "Placement", fieldType: "string" },
            } },
        },
    } } },
    { values: { variationAttributes: {
        width: { type: "field", bundle: BUNDLE, name: "width", label: "Width", fieldType: "number" }, // identical → dedupe
        depth: { type: "field", bundle: BUNDLE, name: "depth", label: "Depth", fieldType: "string" }, // conflicting shape
    } } },
];

const get = jest.fn<(bundle: string, entity: string, options: unknown) => Promise<{ data: Array<{ values: Record<string, unknown> }>, length: number }>>();
const eventListeners: Array<{ source: Array<string>; callback: () => void }> = [];

jest.unstable_mockModule('../content/ContentService.js', () => ({
    default: { getInstance: () => ({
        get,
        getContentSchemaByName: (bundle: string, entity: string) => ({
            getDefinition: () => {
                const definition = definitions[`${bundle}/${entity}`];
                if (!definition) { throw new Error(`no schema for ${bundle}/${entity}`); }
                return definition;
            },
        }),
    }) },
}));

jest.unstable_mockModule('../eventLogs/EventLogService.js', () => ({
    default: { getInstance: () => ({
        on: (source: Array<string>, _actions: Array<string>, callback: () => void) => {
            eventListeners.push({ source, callback });
        },
    }) },
}));

const getEffectiveSchema = jest.fn<(args: unknown) => Promise<{ schema: Record<string, unknown> }>>();
jest.unstable_mockModule('../../resolvers/ContentResolver.js', () => ({
    default: { getInstance: () => ({ getEffectiveSchema }) },
}));

const { default: DynamicFilterSchemaService } = await import("./DynamicFilterSchemaService.js");

describe("DynamicFilterSchemaService", () => {

    beforeEach(() => {
        get.mockReset();
        get.mockResolvedValue({ data: typeRecords, length: typeRecords.length });
        getEffectiveSchema.mockReset();
    });

    it("aggregates the TYPE level: inherited attributes become filter entries", async () => {
        const entries = await DynamicFilterSchemaService.getInstance().getAggregateEntries("ordermanagement", "orderPosition");

        // Aggregated over the PARENT entity of the inheriting schema field.
        expect(get).toHaveBeenCalledWith("masterdata", "productType", expect.objectContaining({ limit: expect.any(Number) }));

        expect(entries).toHaveProperty(["variationValues/width"]);
        const width = entries["variationValues/width"] as unknown as { label: string, fields: ISchema };
        expect(width.label).toContain("Variation");
        expect(width.label).toContain("Width");
        expect(width.fields).toHaveProperty("$eq");

        // The vocabulary definition rides along, so the condition value input
        // renders the vocabulary picker (keys stay the shared keys).
        expect(entries).toHaveProperty(["variationValues/color"]);

        // Repeatable groups offer their MEMBERS.
        expect(entries).toHaveProperty(["variationValues/printJobs/placement"]);
    });

    it("collapses identical attributes and degrades conflicting shapes to a generic entry", async () => {
        const entries = await DynamicFilterSchemaService.getInstance().getAggregateEntries("ordermanagement", "orderPosition");

        // `width` is identical on both types → exactly one specialised entry
        // (number offers more than the generic $eq fallback).
        const width = entries["variationValues/width"] as unknown as { fields: ISchema };
        expect(Object.keys(width.fields).length).toBeGreaterThan(1);

        // `depth` is number on one type, string on the other → the generic
        // fallback ("form"-mode unknown = $eq, plus the universal $not
        // wrapper); the query path stays.
        const depth = entries["variationValues/depth"] as unknown as { fields: ISchema };
        expect(Object.keys(depth.fields).sort()).toEqual(["$eq", "$not"]);
    });

    it("caches the aggregate and recomputes after a source content event", async () => {
        const service = DynamicFilterSchemaService.getInstance();
        const first = await service.getAggregateEntries("ordermanagement", "orderPosition");
        const second = await service.getAggregateEntries("ordermanagement", "orderPosition");
        expect(second).toBe(first); // cache hit — no recompute

        const subscription = eventListeners.find(listener => listener.source.join("/") === "content/masterdata/productType");
        expect(subscription).toBeDefined();
        subscription?.callback();

        const third = await service.getAggregateEntries("ordermanagement", "orderPosition");
        expect(third).not.toBe(first); // invalidated → recomputed
    });

    it("resolves SCOPED entries through the record's effective schema, user-scoped", async () => {
        getEffectiveSchema.mockResolvedValue({ schema: {
            width: { type: "field", bundle: BUNDLE, name: "width", label: "Width", fieldType: "number" },
            special: { type: "field", bundle: BUNDLE, name: "special", label: "Special", fieldType: "string" },
        } });

        const entries = await DynamicFilterSchemaService.getInstance().getScopedEntries(
            { } as never,
            "ordermanagement", "orderPosition",
            "Content__masterdata__product.60225da27a5b7d4bff0bf500",
        );

        expect(getEffectiveSchema).toHaveBeenCalledWith(expect.objectContaining({
            hid: "Content__masterdata__product.60225da27a5b7d4bff0bf500",
            fieldName: "variationAttributes",
        }));
        // Product-specific extras are exactly what SCOPED adds over the aggregate.
        expect(entries).toHaveProperty(["variationValues/special"]);
    });

    it("ignores a source hid of a foreign type", async () => {
        const entries = await DynamicFilterSchemaService.getInstance().getScopedEntries(
            { } as never,
            "ordermanagement", "orderPosition",
            "Content__system__users.60225da27a5b7d4bff0bf600",
        );

        expect(getEffectiveSchema).not.toHaveBeenCalled();
        expect(entries).toEqual({});
    });

    it("merges entries into a filter form definition", () => {
        const definition = { filters: { items: { fields: { existing: { name: "existing" } } } } } as unknown as ISchema;
        DynamicFilterSchemaService.getInstance().mergeIntoFilterFormDefinition(definition, {
            "variationValues/width": { name: "variationValues/width" } as unknown as ISchema[string],
        });

        const fields = (definition as unknown as { filters: { items: { fields: Record<string, unknown> } } }).filters.items.fields;
        expect(Object.keys(fields).sort()).toEqual(["existing", "variationValues/width"]);
    });
});
