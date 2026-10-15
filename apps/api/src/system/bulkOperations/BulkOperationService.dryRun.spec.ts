import type { IValues } from "../fields/BaseCollection.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import BulkOperationService from "./BulkOperationService.js";

/**
 * The bulk preview is a read and leaves the core like one: an api key's secret (a field flagged
 * `sensitive`) is never in a previewed record, whether the run would delete or update it, and the
 * resolver's read view of the caller applies on top through the `project` callback, judged on the
 * stored record, and its per-record gate (`admit`) turns a refused record into an error.
 */
describe("BulkOperationService.dryRun: credentials stay in the core", () => {

    const test = new TestSetup();
    const OWNER_HID = new HerpId("Content__system__users").toString();
    const SECRET = "BULK-PREVIEW-SECRET-0123456789abcdef";

    /** An api key the way an app install stores one: the supplied secret is kept verbatim. */
    async function createApiKey(label: string): Promise<string> {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "userApiKeys");
        const now = new Date();
        const built = schema.build({
            label,
            secret: SECRET,
            createdBy: OWNER_HID,
            updatedBy: OWNER_HID,
            createdAt: now,
            updatedAt: now,
        });
        const created = await ContentService.getInstance().create(built);
        return created._hid.toString();
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
    });

    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    it("control: the secret is stored on the key", async () => {
        const hid = await createApiKey("Control");
        const stored = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity: "userApiKeys", id: hid });
        expect(String(stored.values.secret)).toBe(SECRET);
    });

    it("previews a delete without the secret", async () => {
        const hid = await createApiKey("Integration");

        const result = await BulkOperationService.getInstance().dryRun({ bundle: "system", entity: "userApiKeys", hids: [hid], action: "delete" });

        expect(result.errors).toEqual([]);
        expect(result.data).toHaveLength(1);
        expect(result.data[0]._hid).toBe(hid);
        expect(result.data[0].label).toBe("Integration");
        expect(result.data[0]).not.toHaveProperty("secret");
        expect(JSON.stringify(result)).not.toContain(SECRET);
    });

    it("previews an update without the secret, the change itself intact", async () => {
        const hid = await createApiKey("Old label");

        const result = await BulkOperationService.getInstance().dryRun({
            bundle: "system",
            entity: "userApiKeys",
            hids: [hid],
            action: "update",
            operations: [{ field: "label", operation: "set", value: "New label" }],
        });

        expect(result.errors).toEqual([]);
        expect(result.data[0].label).toBe("New label");
        expect(result.data[0]).not.toHaveProperty("secret");
        expect(result.changes[hid].label).toEqual({ before: "Old label", after: "New label" });
        expect(JSON.stringify(result)).not.toContain(SECRET);
    });

    it("applies the caller's read view after the credentials are gone", async () => {
        const hid = await createApiKey("Projected");
        const seen: IValues[] = [];

        const result = await BulkOperationService.getInstance().dryRun({
            bundle: "system",
            entity: "userApiKeys",
            hids: [hid],
            action: "delete",
            project: (values) => {
                seen.push(values);
                const { label: _label, ...rest } = values;
                return rest as IValues;
            },
        });

        expect(seen).toHaveLength(1);
        expect(seen[0]).not.toHaveProperty("secret");
        expect(result.data[0]).not.toHaveProperty("label");
        expect(result.data[0]._hid).toBe(hid);
    });

    it("shows a change on a field the caller's read view hides without its values", async () => {
        const hid = await createApiKey("Hidden label");

        const result = await BulkOperationService.getInstance().dryRun({
            bundle: "system",
            entity: "userApiKeys",
            hids: [hid],
            action: "update",
            operations: [{ field: "label", operation: "set", value: "New label" }],
            project: (values) => {
                const { label: _label, ...rest } = values;
                return rest as IValues;
            },
        });

        expect(result.errors).toEqual([]);
        expect(result.data[0]).not.toHaveProperty("label");
        expect(result.changes[hid].label).toEqual({ before: null, after: null });
        expect(JSON.stringify(result)).not.toContain("Hidden label");
    });

    it("judges the caller's view on the stored record and lists a record the gate refuses as an error", async () => {
        const hid = await createApiKey("Stored label");
        const stored: IValues[] = [];

        const result = await BulkOperationService.getInstance().dryRun({
            bundle: "system",
            entity: "userApiKeys",
            hids: [hid],
            action: "update",
            operations: [{ field: "label", operation: "set", value: "New label" }],
            project: (values, record) => {
                stored.push(record);
                return values;
            },
        });
        expect(result.data[0].label).toBe("New label");
        expect(stored.map((record) => record.label)).toEqual(["Stored label", "Stored label"]);

        const refused = await BulkOperationService.getInstance().dryRun({
            bundle: "system",
            entity: "userApiKeys",
            hids: [hid],
            action: "update",
            operations: [{ field: "label", operation: "set", value: "New label" }],
            admit: () => { throw new Error("Not yours"); },
        });
        expect(refused.data).toEqual([]);
        expect(refused.changes).toEqual({});
        expect(refused.errors).toEqual([{ hid, message: "Not yours" }]);
    });

    it("refuses an operation on a system field, the owner field included", () => {
        for (const field of ["createdBy", "createdAt", "updatedBy", "tenant", "deleted"]) {
            expect(() => BulkOperationService.getInstance().assertRequest({ hids: ["x"], operations: [{ field, operation: "set", value: "y" }] })).toThrow(`The field ${field} cannot be edited in bulk`);
        }
        expect(() => BulkOperationService.getInstance().assertRequest({ hids: ["x"], operations: [{ field: "label", operation: "set", value: "y" }] })).not.toThrow();
    });
});
