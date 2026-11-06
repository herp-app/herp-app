import { jest } from "@jest/globals";
import type Bundle from "../bundles/Bundle.js";
import type Content from "../content/Content.js";
import type ContentSchema from "../content/ContentSchema.js";
import type Entity from "../entities/Entity.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FieldService from "../fields/FieldService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import Filter from "../filters/Filter.js";
import Schema from "../schemas/Schema.js";
import UsageService from "./UsageService.js";

/**
 * @file Tests of UsageService: the reference sites of a content type (references, assets, lists,
 * documents, a referenceMultiple naming no type as a site of every content type, dynamic document
 * values) and the system-level usage count, static and dynamic sites alike.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Registered (FieldService) fields a document may reference by hid string. */
const ATTACHMENT_FIELD = "Field__asset.612400000000000000000020";
const NOTE_FIELD = "Field__string.612400000000000000000021";

const CUSTOMER_HID = "Content__crm__customers.612400000000000000000001";
const ASSET_HID = "Content__system__assets.612400000000000000000002";
/** A target no static site points at — only dynamic sites can match it. */
const UNTYPED_HID = "Content__foo__bars.612400000000000000000003";

/**
 * A REAL schema covering every walk branch: plain reference, asset,
 * multiple-of-asset, asset nested in a document, a `dynamicDocumentValues`
 * field at the top level and one inside a repeatable group, plus the
 * soft-delete flag the count filters must demand.
 */
const orderSchema = new Schema("Content__sales__orders").load({
    customer: { type: "field", bundle: BUNDLE, name: "customer", label: "Customer", fieldType: "reference", reference: { type: "Content__crm__customers" } },
    printFile: { type: "field", bundle: BUNDLE, name: "printFile", label: "Print file", fieldType: "asset", assetType: "AssetType.612400000000000000000010", optional: true },
    printFiles: {
        type: "field", bundle: BUNDLE, name: "printFiles", label: "Print files", fieldType: "multiple", optional: true,
        items: { type: "field", bundle: BUNDLE, name: "printFilesItem", label: "Print files item", fieldType: "asset", assetType: "AssetType.612400000000000000000010", optional: true },
    },
    details: {
        type: "field", bundle: BUNDLE, name: "details", label: "Details", fieldType: "document", optional: true,
        fields: {
            note: { type: "field", bundle: BUNDLE, name: "note", label: "Note", fieldType: "string", optional: true },
            attachment: { type: "field", bundle: BUNDLE, name: "attachment", label: "Attachment", fieldType: "asset", assetType: "AssetType.612400000000000000000010", optional: true },
        },
    },
    attributeValues: {
        type: "field", bundle: BUNDLE, name: "attributeValues", label: "Attributes", fieldType: "dynamicDocumentValues", optional: true,
        schemaSource: { referenceField: "customer", schemaField: "attributes" },
    },
    positions: {
        type: "field", bundle: BUNDLE, name: "positions", label: "Positions", fieldType: "multiple", optional: true,
        items: {
            type: "field", bundle: BUNDLE, name: "position", label: "Position", fieldType: "document", optional: true,
            fields: {
                attributes: {
                    type: "field", bundle: BUNDLE, name: "attributes", label: "Attributes", fieldType: "dynamicDocumentValues", optional: true,
                    schemaSource: { referenceField: "customer", schemaField: "attributes" },
                },
            },
        },
    },
    deleted: { type: "field", bundle: BUNDLE, name: "deleted", label: "Deleted", fieldType: "boolean", optional: true },
});

type OperatorMap = Partial<Record<"$eq" | "$ne" | "$in" | "$exists", unknown>>;

/** The built filter's per-path operator maps (empty for missing filters). */
function fieldsOf(filter: Filter | undefined): Record<string, OperatorMap> {
    return (filter?.values.fields ?? {}) as Record<string, OperatorMap>;
}

function record(values: Record<string, unknown>): Content {
    return { values } as unknown as Content;
}

function page(data: Content[], length: number = data.length): IListResponse<Content> {
    return { data, length };
}

type GetSpy = ReturnType<typeof spyOnGet>;
function spyOnGet() {
    return jest.spyOn(ContentService.getInstance(), "get");
}

describe("UsageService", () => {

    beforeEach(() => {
        const entity = {
            values: { bundle: "Bundle.612400000000000000000000", name: "orders", label: "Orders" },
        } as unknown as Entity;
        jest.spyOn(EntityService.getInstance(), "getEntities")
            .mockReturnValue({ data: [entity], length: 1 } as IListResponse<Entity>);
        jest.spyOn(BundleService.getInstance(), "getBundleById")
            .mockReturnValue({ name: "sales" } as unknown as Bundle);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue(orderSchema as unknown as ContentSchema);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("collectReferenceSites", () => {

        it("resolves document sub-fields configured as field hids — in blocks and repeated documents too (regression)", () => {
            // Configured documents carry their sub-fields as hid strings that
            // FieldDocument resolves through FieldService; the definition keeps
            // the raw strings, so the walk must use the resolved sub-schema.
            const registry: Record<string, ReturnType<typeof getFieldInstance>> = {
                [ATTACHMENT_FIELD]: getFieldInstance({ _hid: ATTACHMENT_FIELD, type: "field", bundle: BUNDLE, name: "attachment", label: "Attachment", fieldType: "asset", assetType: "AssetType.612400000000000000000010", optional: true }),
                [NOTE_FIELD]: getFieldInstance({ _hid: NOTE_FIELD, type: "field", bundle: BUNDLE, name: "note", label: "Note", fieldType: "string", optional: true }),
            };
            jest.spyOn(FieldService.getInstance(), "getFieldById")
                .mockImplementation(((id: string) => registry[id]) as typeof FieldService.prototype.getFieldById);

            const specificationSchema = new Schema("Content__sales__specifications").load({
                details: {
                    type: "field", bundle: BUNDLE, name: "details", label: "Details", fieldType: "document", optional: true,
                    fields: { attachment: ATTACHMENT_FIELD, note: NOTE_FIELD },
                },
                sections: {
                    type: "field", bundle: BUNDLE, name: "sections", label: "Sections", fieldType: "multiple", optional: true,
                    items: {
                        type: "field", bundle: BUNDLE, name: "section", label: "Section", fieldType: "document", optional: true,
                        fields: { cover: ATTACHMENT_FIELD },
                    },
                },
                layout: {
                    type: "field", bundle: BUNDLE, name: "layout", label: "Layout", fieldType: "block", optional: true,
                    fields: {
                        hero: {
                            type: "field", bundle: BUNDLE, name: "hero", label: "Hero", fieldType: "document", optional: true,
                            fields: { image: ATTACHMENT_FIELD },
                        },
                    },
                },
            });
            jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
                .mockReturnValue(specificationSchema as unknown as ContentSchema);

            const sites = UsageService.getInstance().collectReferenceSites("Content__system__assets");
            expect(sites.map(site => site.path).sort()).toEqual(["details.attachment", "layout.hero.image", "sections.cover"]);
            // The label comes from the RESOLVED field, not from the hid string.
            expect(sites.find(site => site.path === "details.attachment")?.fieldLabel).toBe("Attachment");
            expect(sites.every(site => site.dynamic === undefined)).toBe(true);
        });

        it("collects static reference/asset sites, arrays and documents included (regression)", () => {
            const assetSites = UsageService.getInstance().collectReferenceSites("Content__system__assets");
            expect(assetSites.map(site => site.path).sort()).toEqual(["details.attachment", "printFile", "printFiles"]);
            expect(assetSites.every(site => site.dynamic === undefined)).toBe(true);
            expect(assetSites[0]).toMatchObject({ bundle: "sales", entity: "orders", entityLabel: "Orders" });

            const customerSites = UsageService.getInstance().collectReferenceSites("Content__crm__customers");
            expect(customerSites.map(site => site.path)).toEqual(["customer"]);
        });

        it("takes a referenceMultiple naming no type as a site of every content type, alone or as a list's items", () => {
            const anyRecord = { type: "field" as const, bundle: BUNDLE, name: "link", label: "Link", fieldType: "referenceMultiple" as const, optional: true };
            const mailSchema = new Schema("Content__mail__mails").load({
                link: anyRecord,
                links: { type: "field", bundle: BUNDLE, name: "links", label: "Links", fieldType: "multiple", optional: true, items: anyRecord },
                customerLinks: {
                    type: "field", bundle: BUNDLE, name: "customerLinks", label: "Customer links", fieldType: "multiple", optional: true,
                    items: { ...anyRecord, references: [{ type: "Content__crm__customers" }] },
                },
            });
            jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
                .mockReturnValue(mailSchema as unknown as ContentSchema);

            const paths = (targetType: string) => UsageService.getInstance().collectReferenceSites(targetType).map(site => site.path).sort();
            expect(paths("Content__crm__customers")).toEqual(["customerLinks", "link", "links"]);
            expect(paths("Content__sales__orders")).toEqual(["link", "links"]);
            expect(paths("Content__system__assets")).toEqual(["link", "links"]);
            expect(paths("Field__string")).toEqual([]);
        });

        it("yields dynamicDocumentValues sites only when opted in, marked and for ANY content target", () => {
            // Default off: consumers doing $eq path queries never see them.
            const withoutDynamic = UsageService.getInstance().collectReferenceSites("Content__system__assets");
            expect(withoutDynamic.some(site => site.dynamic)).toBe(false);

            // Opted in: added on top of the static sites, marked dynamic.
            const withDynamic = UsageService.getInstance().collectReferenceSites("Content__system__assets", { includeDynamic: true });
            expect(withDynamic.filter(site => site.dynamic).map(site => site.path).sort()).toEqual(["attributeValues", "positions.attributes"]);
            expect(withDynamic).toHaveLength(withoutDynamic.length + 2);

            // Target-agnostic: a type no static field points at still gets them.
            const foreignTarget = UsageService.getInstance().collectReferenceSites("Content__foo__bars", { includeDynamic: true });
            expect(foreignTarget.map(site => site.path).sort()).toEqual(["attributeValues", "positions.attributes"]);
            expect(foreignTarget.every(site => site.dynamic === true)).toBe(true);
        });
    });

    describe("countUsages", () => {

        it("returns 0 for non-content hids without querying", async () => {
            const getSpy: GetSpy = spyOnGet();
            await expect(UsageService.getInstance().countUsages("User.612400000000000000000009")).resolves.toBe(0);
            expect(getSpy).not.toHaveBeenCalled();
        });

        it("counts static sites through a BUILT filter and uses the query total", async () => {
            const getSpy: GetSpy = spyOnGet();
            getSpy.mockImplementation(async (_bundle, _entity, args) => {
                const fields = fieldsOf(args?.filter);
                if (fields["customer"]?.$eq !== undefined) {
                    // `length` is the total match count independent of `limit`.
                    return page([], 3);
                }
                return page([]);
            });

            await expect(UsageService.getInstance().countUsages(CUSTOMER_HID)).resolves.toBe(3);

            const staticCall = getSpy.mock.calls.find(([, , args]) => fieldsOf(args?.filter)["customer"] !== undefined);
            expect(staticCall).toBeDefined();
            const [bundle, entity, args] = staticCall as NonNullable<typeof staticCall>;
            expect(bundle).toBe("sales");
            expect(entity).toBe("orders");
            expect(args?.limit).toBe(1);
            // A real, schema-built Filter — the adapter refuses anything else.
            expect(args?.filter).toBeInstanceOf(Filter);
            expect(fieldsOf(args?.filter)["customer"]).toEqual({ $eq: CUSTOMER_HID });
            // Live records only.
            expect(fieldsOf(args?.filter)["deleted"]).toEqual({ $ne: true });
        });

        it("finds the hid inside dynamic values — flat, and inside a repeatable-group entry", async () => {
            const getSpy: GetSpy = spyOnGet();
            getSpy.mockImplementation(async (_bundle, _entity, args) => {
                const fields = fieldsOf(args?.filter);
                if (fields["attributeValues"]?.$exists === true) {
                    return page([
                        record({ attributeValues: { file: ASSET_HID, width: 500 } }),            // flat hit
                        record({ attributeValues: { rows: [{ note: "x" }, { file: ASSET_HID }] } }), // group hit
                        record({ attributeValues: { other: "no reference here" } }),             // miss
                    ]);
                }
                if (fields["positions.attributes"]?.$exists === true) {
                    return page([
                        // Two group entries, one match — the record counts ONCE.
                        record({ positions: [{ attributes: { file: ASSET_HID } }, { attributes: {} }] }),
                    ]);
                }
                // Static asset sites: no matches.
                return page([], 0);
            });

            // 0 static + 2 (attributeValues) + 1 (positions.attributes)
            await expect(UsageService.getInstance().countUsages(ASSET_HID)).resolves.toBe(3);

            const dynamicCall = getSpy.mock.calls.find(([, , args]) => fieldsOf(args?.filter)["attributeValues"] !== undefined);
            expect(dynamicCall).toBeDefined();
            const [, , args] = dynamicCall as NonNullable<typeof dynamicCall>;
            expect(args?.filter).toBeInstanceOf(Filter);
            expect(fieldsOf(args?.filter)["attributeValues"]).toEqual({ $exists: true });
            expect(fieldsOf(args?.filter)["deleted"]).toEqual({ $ne: true });
        });

        it("returns 0 when the hid appears nowhere in the dynamic values", async () => {
            const getSpy: GetSpy = spyOnGet();
            getSpy.mockImplementation(async (_bundle, _entity, args) => {
                const fields = fieldsOf(args?.filter);
                if (fields["attributeValues"]?.$exists === true) {
                    return page([
                        record({ attributeValues: { file: "Content__system__assets.612400000000000000000099" } }),
                        record({ attributeValues: { rows: [{ note: "nothing" }] } }),
                    ]);
                }
                return page([]);
            });

            await expect(UsageService.getInstance().countUsages(UNTYPED_HID)).resolves.toBe(0);
        });

        it("pages through dynamic candidates and ignores the query total for the dynamic count", async () => {
            const getSpy: GetSpy = spyOnGet();
            getSpy.mockImplementation(async (_bundle, _entity, args) => {
                const fields = fieldsOf(args?.filter);
                if (fields["attributeValues"]?.$exists === true) {
                    const limit = args?.limit ?? 0;
                    if ((args?.skip ?? 0) === 0) {
                        // A FULL first page forces a second fetch; the bogus
                        // total (9999) must not leak into the result.
                        return page(Array.from({ length: limit }, () => record({ attributeValues: { file: UNTYPED_HID } })), 9999);
                    }
                    return page([record({ attributeValues: { file: UNTYPED_HID } })], 9999);
                }
                return page([]);
            });

            const total = await UsageService.getInstance().countUsages(UNTYPED_HID);

            const dynamicCalls = getSpy.mock.calls.filter(([, , args]) => fieldsOf(args?.filter)["attributeValues"] !== undefined);
            expect(dynamicCalls).toHaveLength(2);
            const firstArgs = dynamicCalls[0][2];
            const secondArgs = dynamicCalls[1][2];
            expect(firstArgs?.skip ?? 0).toBe(0);
            expect(secondArgs?.skip).toBe(firstArgs?.limit);
            expect(total).toBe((firstArgs?.limit ?? 0) + 1);
        });

        it("keeps counting the remaining sites when one site fails (logged, not swallowed into a wrong total)", async () => {
            const getSpy: GetSpy = spyOnGet();
            getSpy.mockImplementation(async (_bundle, _entity, args) => {
                const fields = fieldsOf(args?.filter);
                if (fields["customer"] !== undefined) {
                    throw new Error("site unavailable");
                }
                if (fields["attributeValues"]?.$exists === true) {
                    return page([record({ attributeValues: { buyer: CUSTOMER_HID } })]);
                }
                return page([]);
            });

            await expect(UsageService.getInstance().countUsages(CUSTOMER_HID)).resolves.toBe(1);
        });
    });
});
