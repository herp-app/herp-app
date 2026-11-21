import { jest } from "@jest/globals";
import type Filter from "../system/filters/Filter.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import UsageService from "../system/usages/UsageService.js";
import UsageResolver from "./UsageResolver.js";

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

const ASSET_HID = new HerpId("Content__system__assets").toString();
const ORDER_PRINT_FILE = new HerpId("Content__foo__orders").toString();
const ORDER_ATTACHMENT = new HerpId("Content__foo__orders").toString();
const ORDER_SPECIFICATION = new HerpId("Content__foo__orders").toString();
const ORDER_UNRELATED = new HerpId("Content__foo__orders").toString();

/** A registered asset field a document references by hid (the configured shape). */
const attachmentField = {
    _hid: new HerpId("Field__asset").toString(),
    type: "field",
    bundle: SYSTEM_BUNDLE,
    fieldType: "asset",
    assetType: new HerpId("AssetType").toString(),
    name: "attachment",
    label: "Attachment",
    optional: true,
};

type OperatorMap = Partial<Record<"$eq" | "$exists", unknown>>;

/** The built filter's per-path operator maps (empty for missing filters). */
function fieldsOf(filter: Filter | undefined): Record<string, OperatorMap> {
    return (filter?.values.fields ?? {}) as Record<string, OperatorMap>;
}

/**
 * The listing must agree with the delete guard (UsageService.countUsages):
 * the same sites — static asset fields, asset fields inside configured
 * documents, and dynamic-document values — through the REAL schema, filter
 * and permission stack, with only the storage mocked.
 */
describe("UsageResolver", () => {

    const test = new TestSetup();
    let logSpy: ReturnType<typeof jest.spyOn>;

    /** Storage: which stored orders reference the asset, and where. */
    const orders: Record<string, IValues> = {
        printFile: { _hid: ORDER_PRINT_FILE, printFile: ASSET_HID },
        attachment: { _hid: ORDER_ATTACHMENT, details: { attachment: ASSET_HID } },
        specification: { _hid: ORDER_SPECIFICATION, specification: { file: ASSET_HID, width: 500 } },
        unrelated: { _hid: ORDER_UNRELATED, specification: { other: "no reference here" } },
    };

    function mockStorage(options: { failOn?: string } = {}) {
        const select = (filter: Filter | undefined): IValues[] => {
            const fields = fieldsOf(filter);
            if (options.failOn && fields[options.failOn] !== undefined) {
                throw new Error("site unavailable");
            }
            if (fields["printFile"]?.$eq !== undefined) { return [orders.printFile]; }
            if (fields["details.attachment"]?.$eq !== undefined) { return [orders.attachment]; }
            // Dynamic candidates: everything that holds a specification —
            // the value walk decides which of them actually match.
            if (fields["specification"]?.$exists === true) { return [orders.specification, orders.unrelated]; }
            return [];
        };
        test.mocks.MongoAdapter.findDocuments.mockImplementation(async (_collection: string, _schema: unknown, args?: { filter?: Filter }) => select(args?.filter));
        test.mocks.MongoAdapter.countDocuments.mockImplementation(async (_collection: string, _schema: unknown, filter?: Filter) => select(filter).length);
    }

    beforeAll(async () => {
        const bundle = ConfigurationGenerator.bundles.bundle({ name: "foo" });
        test.addConfiguration(bundle);
        test.addConfiguration(attachmentField);

        const entity = ConfigurationGenerator.entities.entity({ numberOfFields: 0, name: "orders", bundle: bundle._hid.toString() });
        entity.label = "Orders";
        Object.assign(entity.fields as Record<string, unknown>, {
            customer: { ...ConfigurationGenerator.fields.fieldReference({ type: "Content__system__users" }), name: "customer", label: "Customer", optional: true },
            printFile: { ...attachmentField, _hid: new HerpId("Field__asset").toString(), name: "printFile", label: "Print file" },
            // Configured document: its sub-field is a hid string resolved via FieldService.
            details: { ...ConfigurationGenerator.fields.fieldDocument({ attachment: attachmentField._hid }), name: "details", label: "Details", optional: true },
            specification: {
                _hid: new HerpId("Field__dynamicDocumentValues").toString(),
                type: "field",
                bundle: SYSTEM_BUNDLE,
                fieldType: "dynamicDocumentValues",
                name: "specification",
                label: "Specification",
                optional: true,
                schemaSource: { referenceField: "customer", schemaField: "attributes" },
            },
        });
        test.addConfiguration(entity);

        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        mockStorage();
        logSpy = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockImplementation(options => ({
            id: "log", timestamp: "", category: "data", readableOnUi: false, ...options,
        }));
    });

    afterEach(async () => {
        logSpy.mockRestore();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("returns an empty listing for non-content hids without touching storage", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const result = await UsageResolver.getInstance().usages({ user, hid: "User.612400000000000000000009" });
        expect(result).toEqual({ data: [], length: 0, total: 0, hidden: 0 });
        expect(test.mocks.MongoAdapter.findDocuments).not.toHaveBeenCalled();
    });

    it("lists the usages the delete guard counts: static field, field inside a configured document, dynamic document value", async () => {
        const user = test.createUser(ContentGenerator.users.user());

        const result = await UsageResolver.getInstance().usages({ user, hid: ASSET_HID });

        expect(result.data.map(group => group.path).sort()).toEqual(["details.attachment", "printFile", "specification"]);
        expect(result.length).toBe(3);

        const byPath = Object.fromEntries(result.data.map(group => [group.path, group]));
        expect(byPath["printFile"]).toMatchObject({ bundle: "foo", entity: "orders", entityLabel: "Orders", fieldLabel: "Print file", readable: 1, total: 1, hidden: 0 });
        expect(byPath["printFile"].contents.map(content => String(content._hid))).toEqual([ORDER_PRINT_FILE]);

        // Asset referenced from a field inside a document field (hid-configured sub-field).
        expect(byPath["details.attachment"]).toMatchObject({ fieldLabel: "Attachment", readable: 1, total: 1, hidden: 0 });
        expect(byPath["details.attachment"].contents.map(content => String(content._hid))).toEqual([ORDER_ATTACHMENT]);

        // Asset referenced from a dynamic document value: matched by value,
        // so the unrelated candidate is not listed.
        expect(byPath["specification"]).toMatchObject({ dynamic: true, fieldLabel: "Specification", readable: 1, total: 1, hidden: 0 });
        expect(byPath["specification"].contents.map(content => String(content._hid))).toEqual([ORDER_SPECIFICATION]);

        // The listing and the delete guard agree.
        expect(result).toMatchObject({ total: 3, hidden: 0 });
        await expect(UsageService.getInstance().countUsages(ASSET_HID)).resolves.toBe(3);
        expect(logSpy).not.toHaveBeenCalled();
    });

    it("keeps the listing permission-scoped but reports the unreadable remainder as hidden — silently", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Content__foo__orders", ["read"], { type: "disallow" }),
        ]));

        const result = await UsageResolver.getInstance().usages({ user, hid: ASSET_HID });

        expect(result.data).toHaveLength(3);
        for (const group of result.data) {
            expect(group.contents).toEqual([]);
            expect(group).toMatchObject({ readable: 0, total: 1, hidden: 1 });
        }
        expect(result).toMatchObject({ total: 3, hidden: 3 });
        // A permission denial is the expected outcome, not a system error.
        expect(logSpy).not.toHaveBeenCalled();
    });

    it("logs a failing site (not readable on the UI) and still lists the others", async () => {
        mockStorage({ failOn: "printFile" });
        const user = test.createUser(ContentGenerator.users.user());

        const result = await UsageResolver.getInstance().usages({ user, hid: ASSET_HID });

        expect(result.data.map(group => group.path).sort()).toEqual(["details.attachment", "specification"]);
        expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
            variant: "error",
            readableOnUi: false,
            message: expect.stringContaining(`"${ASSET_HID}" at foo/orders "printFile"`),
        }));
    });
});
