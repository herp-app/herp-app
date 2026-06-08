import { jest } from "@jest/globals";
// Prime the module graph before ContentService enters it — avoids a latent
// "Schema before initialization" circular-import order issue (same priming
// the resolver specs rely on).
import "../../../test/ConfigurationGenerator.js";
import VersionService from "./VersionService.js";
import ContentService from "../content/ContentService.js";

describe("VersionService.record", () => {

    const built = { _hid: "Content__system__versions.x" };
    let buildMock: jest.Mock;
    let getSchemaMock: ReturnType<typeof jest.spyOn>;
    let createMock: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        buildMock = jest.fn().mockReturnValue(built);
        getSchemaMock = jest
            .spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: buildMock } as any);
        createMock = jest
            .spyOn(ContentService.getInstance(), "create")
            .mockResolvedValue(built as any);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("builds version values from an update and persists them", async () => {
        await VersionService.getInstance().record({
            action: "update",
            parentHid: "Content__his__order.1",
            before: { name: "old", amount: 1 },
            after: { name: "new", amount: 1 },
            actor: "User.7",
        });

        expect(getSchemaMock).toHaveBeenCalledWith("system", "versions");

        const values = buildMock.mock.calls[0][0] as any;
        expect(values.parent).toBe("Content__his__order.1");
        expect(values.action).toBe("update");
        expect(JSON.parse(values.changes)).toEqual([
            { path: "name", before: "old", after: "new" },
        ]);
        expect(values.createdBy).toBe("User.7");
        expect(values.createdAt).toBeInstanceOf(Date);

        expect(createMock).toHaveBeenCalledWith(built);
    });

    it("records a create with empty changes", async () => {
        await VersionService.getInstance().record({
            action: "create",
            parentHid: "Content__his__order.2",
            after: { name: "x" },
            actor: "User.7",
        });
        const values = buildMock.mock.calls[0][0] as any;
        expect(values.action).toBe("create");
        expect(values.changes).toBe("[]");
        expect(createMock).toHaveBeenCalled();
    });
});
