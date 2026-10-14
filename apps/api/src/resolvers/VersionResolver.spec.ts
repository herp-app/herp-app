import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import VersionResolver from "./VersionResolver.js";
import VersionService from "../system/versions/VersionService.js";
import PermissionError from "../system/permissions/PermissionError.js";

// Touch the generator so the module graph primes (see jestPrime).
void ConfigurationGenerator;

describe("VersionResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });
    afterAll(async () => {
        await test.afterAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
        jest.restoreAllMocks();
    });

    // The history follows the record (ContentResolver.historyReaderFor): besides the
    // Version grant, the caller reads the orders themselves.
    const grantHistory = (perm: { schema: string; actions: string[] }) =>
        test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(perm.schema, perm.actions),
            ContentGenerator.users.permission("Content__his__order", ["read"]),
        ]));

    // The list is broad and filterable; permission is enforced per result — each
    // record is dropped unless the caller may read its type's history and the record.
    const orderFilter = { _hid: "", fields: { parent: { $eq: "Content__his__order.1" } } } as any;

    it("list: entity-level read keeps the entity's records", async () => {
        const user = grantHistory({ schema: "Version__his__order", actions: ["read"] });
        const listMock = jest.spyOn(VersionService.getInstance(), "list")
            .mockResolvedValue([{ parent: "Content__his__order.1" }] as any);

        const result = await VersionResolver.getInstance().list({ user, filter: orderFilter });

        expect(listMock).toHaveBeenCalledWith(orderFilter.fields);
        expect(result).toEqual({ data: [{ parent: "Content__his__order.1" }], length: 1 });
    });

    it("list: global Version:read covers any entity", async () => {
        const user = grantHistory({ schema: "Version", actions: ["read"] });
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([{ parent: "Content__his__order.1" }] as any);
        const result = await VersionResolver.getInstance().list({ user, filter: orderFilter });
        expect(result.length).toBe(1);
    });

    it("list: bundle-level Version__his:read covers entities of that bundle", async () => {
        const user = grantHistory({ schema: "Version__his", actions: ["read"] });
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([{ parent: "Content__his__order.1" }] as any);
        const result = await VersionResolver.getInstance().list({ user, filter: orderFilter });
        expect(result.length).toBe(1);
    });

    it("list: records of an entity the caller can't read are filtered out", async () => {
        const user = grantHistory({ schema: "Version__his__invoice", actions: ["read"] });
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([{ parent: "Content__his__order.1" }] as any);
        const result = await VersionResolver.getInstance().list({ user, filter: orderFilter });
        expect(result).toEqual({ data: [], length: 0 });
    });

    it("list: content permissions do not grant version access", async () => {
        const user = grantHistory({ schema: "Content__his__order", actions: ["all"] });
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([{ parent: "Content__his__order.1" }] as any);
        const result = await VersionResolver.getInstance().list({ user, filter: orderFilter });
        expect(result).toEqual({ data: [], length: 0 });
    });

    it("list: a Version grant alone shows nothing of a type the caller may not read", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Version__his__order", ["read", "reconstruct"]),
        ]));
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([{ parent: "Content__his__order.1" }] as any);
        const reconstruct = jest.spyOn(VersionService.getInstance(), "reconstruct");

        expect(await VersionResolver.getInstance().list({ user, filter: orderFilter })).toEqual({ data: [], length: 0 });
        expect(await VersionResolver.getInstance().reconstruct({ user, parentHid: "Content__his__order.1" })).toBeUndefined();
        expect(reconstruct).not.toHaveBeenCalled();
    });

    it("reconstruct requires the reconstruct action, not just read", async () => {
        const user = grantHistory({ schema: "Version__his__order", actions: ["read"] });
        await expect(
            VersionResolver.getInstance().reconstruct({ user, parentHid: "Content__his__order.1" }),
        ).rejects.toBeInstanceOf(PermissionError);
    });

    it("reconstruct delegates when reconstruct is granted on the entity", async () => {
        const user = grantHistory({ schema: "Version__his__order", actions: ["reconstruct"] });
        const reconstructMock = jest.spyOn(VersionService.getInstance(), "reconstruct")
            .mockResolvedValue({ name: "reconstructed" } as any);

        const result = await VersionResolver.getInstance().reconstruct({
            user, parentHid: "Content__his__order.1", versionHid: "Content__system__versions.v1",
        });

        expect(reconstructMock).toHaveBeenCalledWith("Content__his__order.1", "Content__system__versions.v1");
        expect(result).toEqual({ name: "reconstructed" });
    });
});
