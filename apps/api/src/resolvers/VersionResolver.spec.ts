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

    const grantHistory = (perm: { schema: string; actions: string[] }) =>
        test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(perm.schema, perm.actions),
        ]));

    it("getHistory: entity-level read grants the entity", async () => {
        const user = grantHistory({ schema: "Version__his__order", actions: ["read"] });
        const historyMock = jest.spyOn(VersionService.getInstance(), "getHistory")
            .mockResolvedValue([{ parent: "Content__his__order.1" }] as any);

        const result = await VersionResolver.getInstance().getHistory({ user, parentHid: "Content__his__order.1" });

        expect(historyMock).toHaveBeenCalledWith("Content__his__order.1");
        expect(result).toEqual([{ parent: "Content__his__order.1" }]);
    });

    it("getHistory: global Version:read covers any entity", async () => {
        const user = grantHistory({ schema: "Version", actions: ["read"] });
        const historyMock = jest.spyOn(VersionService.getInstance(), "getHistory").mockResolvedValue([] as any);
        await VersionResolver.getInstance().getHistory({ user, parentHid: "Content__his__order.1" });
        expect(historyMock).toHaveBeenCalled();
    });

    it("getHistory: bundle-level Version__his:read covers entities of that bundle", async () => {
        const user = grantHistory({ schema: "Version__his", actions: ["read"] });
        const historyMock = jest.spyOn(VersionService.getInstance(), "getHistory").mockResolvedValue([] as any);
        await VersionResolver.getInstance().getHistory({ user, parentHid: "Content__his__order.1" });
        expect(historyMock).toHaveBeenCalled();
    });

    it("getHistory: read on a different entity is denied", async () => {
        const user = grantHistory({ schema: "Version__his__invoice", actions: ["read"] });
        await expect(
            VersionResolver.getInstance().getHistory({ user, parentHid: "Content__his__order.1" }),
        ).rejects.toBeInstanceOf(PermissionError);
    });

    it("getHistory: content permissions do not grant version access", async () => {
        const user = grantHistory({ schema: "Content__his__order", actions: ["all"] });
        await expect(
            VersionResolver.getInstance().getHistory({ user, parentHid: "Content__his__order.1" }),
        ).rejects.toBeInstanceOf(PermissionError);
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
