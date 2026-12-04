import { Readable } from "node:stream";
import type { IAssetBlob } from "herp-types";
import type { IValues } from "../system/fields/BaseCollection.js";
import type User from "../system/user/User.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import SocketService from "../api/websocket/SocketService.js";
import AssetService from "../system/assets/AssetService.js";
import AssetTypeService from "../system/assetTypes/AssetTypeService.js";
import TenantService from "../system/tenants/TenantService.js";
import AssetResolver from "./AssetResolver.js";

/**
 * @file The metadata of an asset is written like the values of a record: it runs the preparation
 * pass of a write before its fields are checked against the asset type, and the checked values are
 * stored. So a timed dateRange without a zone gets the zone of the asset's tenant (else of the
 * default tenant), and a moment in a dateOnly field is cut to its day in that zone, on upload and
 * on a metadata update. Keys the asset type does not declare stay as they were sent. The tenant
 * zones come from a spied TenantService, the blob store is spied too.
 */

// Content events go out via the events socket namespace, not needed here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const ASSET_TYPE = "AssetType.6b06177c860b83966ccb3171";
const PERIOD_FIELD = "Field__dateRange.6b0617976a52c335a777c905";
const DAY_FIELD = "Field__dateOnly.6b0617978decd72450d34b77";
const TENANT_BERLIN = "Content__system__tenants.6b0602809423629940d313c7";
/** A tenant without a zone of its own. */
const TENANT_NO_ZONE = "Content__system__tenants.6b060280b177f93ffd8386bd";

/** Berlin for the Berlin tenant, Auckland for the default tenant (no hid), no zone for the others. */
async function tenantZone(hid?: string): Promise<string | undefined> {
    if (hid === undefined) {
        return "Pacific/Auckland";
    }
    return hid === TENANT_BERLIN ? "Europe/Berlin" : undefined;
}

describe("AssetResolver metadata: time values get the zone of the tenant", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        // The asset type names its fields by hid, as the entity designer writes them.
        test.addConfiguration({ ...ConfigurationGenerator.fields.fieldString(), _hid: PERIOD_FIELD, fieldType: "dateRange", name: "period", label: "Period", optional: true });
        test.addConfiguration({ ...ConfigurationGenerator.fields.fieldString(), _hid: DAY_FIELD, fieldType: "dateOnly", name: "day", label: "Day", optional: true });
        await test.enableMongoAdapter();
        await test.beforeAll();
        await AssetTypeService.getInstance().createAssetType({
            _hid: ASSET_TYPE,
            type: "assetType",
            bundle: SYSTEM_BUNDLE,
            name: "metaTimes",
            label: "Meta times",
            allowed: { extensions: ["pdf"] },
            fields: { period: PERIOD_FIELD, day: DAY_FIELD },
        } as unknown as Parameters<AssetTypeService["createAssetType"]>[0]);
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        test.spy(TenantService.getInstance(), "getTimeZone").mockImplementation(tenantZone);
        const blob: IAssetBlob = { key: "k1", size: 3, mimeType: "application/pdf", checksum: "c1" };
        test.spy(AssetService.getInstance(), "storeBlob").mockResolvedValue(blob);
    });
    afterEach(async () => { await test.afterEach(); });

    const timed = { startLocal: "2026-12-01T09:00", endLocal: "2026-12-01T10:00" };

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Asset", ["all"]),
        ]));
    }

    async function upload(user: User, meta: IValues, tenant?: string): Promise<IValues> {
        return AssetResolver.getInstance().upload({
            user, assetType: ASSET_TYPE, filename: "note.pdf", mimeType: "application/pdf",
            data: Readable.from([Buffer.from("pdf")]), meta, tenant,
        });
    }

    /** The metadata as stored, read back through the resolver. */
    async function storedMeta(user: User, id: string, tenant?: string): Promise<IValues> {
        const asset = await AssetResolver.getInstance().getById({ user, id, tenant });
        return (asset.meta ?? {}) as IValues;
    }

    it("stores a timed dateRange without a zone with the zone of the upload's tenant, and cuts a moment in the zone", async () => {
        const user = privilegedUser();
        const created = await upload(user, { period: timed, day: "2026-11-23T23:30:00Z", source: "scanner" }, TENANT_BERLIN);

        const meta = await storedMeta(user, String(created._hid), TENANT_BERLIN);
        expect(meta.period).toMatchObject({ ...timed, timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
        expect(meta.day).toBe("2026-11-24");
        // A key the asset type does not declare stays as it was sent.
        expect(meta.source).toBe("scanner");
    });

    it("takes the zone of the default tenant when the asset's tenant has no zone", async () => {
        const user = privilegedUser();
        const created = await upload(user, { period: timed }, TENANT_NO_ZONE);

        const meta = await storedMeta(user, String(created._hid), TENANT_NO_ZONE);
        expect(meta.period).toMatchObject({ timeZone: "Pacific/Auckland", start: new Date("2026-11-30T20:00:00.000Z") });
    });

    it("gives a metadata update the zone of the asset's tenant", async () => {
        const user = privilegedUser();
        const created = await upload(user, {}, TENANT_BERLIN);

        await AssetResolver.getInstance().updateMeta({ user, id: String(created._hid), meta: { period: timed }, tenant: TENANT_BERLIN });

        const meta = await storedMeta(user, String(created._hid), TENANT_BERLIN);
        expect(meta.period).toMatchObject({ timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
    });

    it("still refuses metadata that does not fit the asset type", async () => {
        const user = privilegedUser();
        await expect(upload(user, { day: "not a day" }, TENANT_BERLIN)).rejects.toThrow();
    });
});
