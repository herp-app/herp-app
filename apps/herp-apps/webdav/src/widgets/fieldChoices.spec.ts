import { describe, expect, it } from "@jest/globals";
import {
    assetPatchOf,
    assetTypeOptions,
    entityOptions,
    entityPathOf,
    fieldChoices,
    itemFieldsOf,
    recordFieldChoices,
    schemaSourceOf,
    sortFieldChoices,
    targetEntityOf,
    type FieldMap,
} from "./fieldChoices.js";

/**
 * @file Specs of the field lookups of the folder editor: which fields of the record above a node fit
 * each node kind, which fields a list of records can be sorted by, where a reference leads, which fields an embedded item has, what an asset field
 * says about its folder, and the options of the entity and asset type pickers. The field maps are
 * shaped like the fully populated `fields` of `/entities/<bundle>/<entity>`.
 */

const ORDER_FIELDS: FieldMap = {
    orderNo: { fieldType: "string", label: "Order no" },
    customer: { fieldType: "reference", label: "Customer", reference: { type: "Content__crm__customer" } },
    positions: { fieldType: "multiple", label: "Positions", items: { fieldType: "reference", reference: { type: "Content__crm__position" } } },
    owner: { fieldType: "referenceMultiple", label: "Owner", references: [{ type: "Content__crm__person" }] },
    anything: { fieldType: "referenceMultiple", label: "Anything" },
    parts: { fieldType: "multiple", label: "Parts", items: { fieldType: "document", fields: { image: { fieldType: "asset", label: "Image" } } } },
    variants: {
        fieldType: "multiple",
        label: "Variants",
        items: {
            fieldType: "block",
            fields: {
                print: { fieldType: "document", fields: { pdf: { fieldType: "asset", label: "PDF" } } },
                sign: { fieldType: "document", fields: { size: { fieldType: "number", label: "Size" } } },
            },
        },
    },
    logo: { fieldType: "asset", label: "Logo", assetType: "AssetType.6b0000000000000000000001" },
    printFiles: { fieldType: "multiple", label: "Print files", items: { fieldType: "asset", assetType: "AssetType.6b0000000000000000000002" } },
    specs: { fieldType: "dynamicDocumentValues", label: "Specs", schemaSource: { referenceField: "product", schemaField: "attributes" } },
    notPopulated: "Field__string.6b0000000000000000000003",
};

const keys = (choices: ReadonlyArray<{ key: string }>): Array<string> => choices.map((choice) => choice.key);

describe("entityPathOf", () => {
    it("addresses an entity by bundle and name, in both spellings of the mount", () => {
        expect(entityPathOf("crm__order")).toBe("/entities/crm/order");
        expect(entityPathOf({ bundle: "crm", entity: "order" })).toBe("/entities/crm/order");
    });

    it("has no path for an entity that is not named yet or not named right", () => {
        expect(entityPathOf("")).toBeUndefined();
        expect(entityPathOf("order")).toBeUndefined();
        expect(entityPathOf(undefined)).toBeUndefined();
        expect(entityPathOf("{{context(list:/item)}}__x")).toBeUndefined();
    });
});

describe("fieldChoices", () => {
    it("offers the fields each kind can follow, labelled and sorted by label", () => {
        expect(fieldChoices(ORDER_FIELDS, "reference")).toEqual([
            { key: "customer", label: "Customer" },
            { key: "owner", label: "Owner" },
            { key: "anything", label: "Anything" },
            { key: "positions", label: "Positions" },
        ].sort((a, b) => a.label.localeCompare(b.label)));
        expect(keys(fieldChoices(ORDER_FIELDS, "items"))).toEqual(["parts", "variants"]);
        expect(keys(fieldChoices(ORDER_FIELDS, "asset"))).toEqual(["logo", "printFiles"]);
        expect(keys(fieldChoices(ORDER_FIELDS, "dynamicAssets"))).toEqual(["specs"]);
    });

    it("offers nothing without fields", () => {
        expect(fieldChoices(undefined, "asset")).toEqual([]);
    });
});

describe("recordFieldChoices", () => {
    it("offers every populated field of the record for a name template", () => {
        expect(keys(recordFieldChoices(ORDER_FIELDS))).toContain("orderNo");
        expect(keys(recordFieldChoices(ORDER_FIELDS))).not.toContain("notPopulated");
    });
});

describe("sortFieldChoices", () => {
    it("offers the fields with one plain value each, sorted by label", () => {
        const fields: FieldMap = {
            ...ORDER_FIELDS,
            dueDate: { fieldType: "dateOnly", label: "Due" },
            amount: { fieldType: "number", label: "Amount" },
            status: { fieldType: "enumeration", label: "Status" },
            number: { fieldType: "serial", label: "Number" },
            period: { fieldType: "dateRange", label: "Period" },
        };
        expect(keys(sortFieldChoices(fields))).toEqual(["amount", "dueDate", "number", "orderNo", "status"]);
    });

    it("offers nothing without fields", () => {
        expect(sortFieldChoices(undefined)).toEqual([]);
    });
});

describe("targetEntityOf and itemFieldsOf", () => {
    it("follows a reference, a list of references and a reference with one target", () => {
        expect(targetEntityOf(ORDER_FIELDS.customer)).toBe("crm__customer");
        expect(targetEntityOf(ORDER_FIELDS.positions)).toBe("crm__position");
        expect(targetEntityOf(ORDER_FIELDS.owner)).toBe("crm__person");
        expect(targetEntityOf(ORDER_FIELDS.anything)).toBeUndefined();
        expect(targetEntityOf(ORDER_FIELDS.orderNo)).toBeUndefined();
        expect(targetEntityOf(undefined)).toBeUndefined();
    });

    it("gives the fields of an embedded item, of every block variant together", () => {
        expect(Object.keys(itemFieldsOf(ORDER_FIELDS.parts) ?? {})).toEqual(["image"]);
        expect(Object.keys(itemFieldsOf(ORDER_FIELDS.variants) ?? {})).toEqual(["pdf", "size"]);
        expect(itemFieldsOf(ORDER_FIELDS.customer)).toBeUndefined();
    });
});

describe("assetPatchOf and schemaSourceOf", () => {
    it("tells whether an asset folder holds one file or many, and its asset type", () => {
        expect(assetPatchOf(ORDER_FIELDS.logo)).toEqual({ multiple: false, assetType: "AssetType.6b0000000000000000000001" });
        expect(assetPatchOf(ORDER_FIELDS.printFiles)).toEqual({ multiple: true, assetType: "AssetType.6b0000000000000000000002" });
        expect(assetPatchOf(undefined)).toEqual({});
    });

    it("takes the schema source a dynamic values field carries", () => {
        expect(schemaSourceOf(ORDER_FIELDS.specs)).toEqual({ referenceField: "product", schemaField: "attributes" });
        expect(schemaSourceOf(ORDER_FIELDS.logo)).toBeUndefined();
    });
});

describe("entityOptions and assetTypeOptions", () => {
    it("names every entity as bundle__entity with its label, sorted by label", () => {
        const entities = [
            { name: "order", label: "Order", bundle: "Bundle.6b00000000000000000000aa" },
            { name: "customer", label: "Customer", bundle: { _hid: "Bundle.6b00000000000000000000aa", name: "crm" } },
            { name: "lost", label: "Lost", bundle: "Bundle.6b00000000000000000000ff" },
        ];
        const bundles = [{ _hid: "Bundle.6b00000000000000000000aa", name: "crm" }];
        expect(entityOptions(entities, bundles)).toEqual([
            { value: "crm__customer", label: "Customer (crm__customer)" },
            { value: "crm__order", label: "Order (crm__order)" },
        ]);
    });

    it("lists the asset types by label", () => {
        expect(assetTypeOptions([
            { _hid: "AssetType.6b0000000000000000000002", label: "Print file" },
            { _hid: "AssetType.6b0000000000000000000001", label: "Image" },
        ])).toEqual([
            { value: "AssetType.6b0000000000000000000001", label: "Image" },
            { value: "AssetType.6b0000000000000000000002", label: "Print file" },
        ]);
    });
});
