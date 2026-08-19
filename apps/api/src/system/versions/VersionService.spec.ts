import { jest } from "@jest/globals";
// Prime the module graph before ContentService enters it — avoids a latent
// "Schema before initialization" circular-import order issue (same priming
// the resolver specs rely on).
import "../../../test/ConfigurationGenerator.js";
import VersionService from "./VersionService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import VersionSnapshotService from "./VersionSnapshotService.js";
import FilterService from "../filters/FilterService.js";

describe("VersionService.record", () => {

    const built = { _hid: "Content__system__versions.x" };
    let buildMock: jest.Mock;
    let getSchemaMock: ReturnType<typeof jest.spyOn>;
    let createMock: ReturnType<typeof jest.spyOn>;
    let snapshotMock: ReturnType<typeof jest.spyOn>;
    let entityMock: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
        buildMock = jest.fn().mockReturnValue(built);
        getSchemaMock = jest
            .spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: buildMock } as any);
        createMock = jest
            .spyOn(ContentService.getInstance(), "create")
            .mockResolvedValue(built as any);
        snapshotMock = jest
            .spyOn(VersionSnapshotService.getInstance(), "write")
            .mockResolvedValue(undefined as any);
        // Default: entity not found -> snapshots on.
        entityMock = jest
            .spyOn(EntityService.getInstance(), "getEntityByName")
            .mockReturnValue(undefined as any);
        // list builds a Filter via FilterService — stub it (schema is mocked).
        jest.spyOn(FilterService.getInstance(), "getFilterSchema")
            .mockReturnValue({ build: () => ({}) } as any);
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

    it("writes a full snapshot of the post-change state", async () => {
        await VersionService.getInstance().record({
            action: "update",
            parentHid: "Content__his__order.1",
            before: { name: "old" },
            after: { name: "new", amount: 2 },
            actor: "User.7",
            tenant: "Content__system__tenants.T1",
        });

        expect(snapshotMock).toHaveBeenCalledTimes(1);
        const snap = snapshotMock.mock.calls[0][0] as any;
        expect(snap.parent).toBe("Content__his__order.1");
        expect(snap.action).toBe("update");
        expect(JSON.parse(snap.snapshot)).toEqual({ name: "new", amount: 2 });
        expect(snap.version).toBe("Content__system__versions.x");
        expect(snap.createdBy).toBe("User.7");
        expect(snap.tenant).toBe("Content__system__tenants.T1");
    });

    it("skips the snapshot when the entity opts out (disableVersionSnapshot:true)", async () => {
        entityMock.mockReturnValue({ values: { disableVersionSnapshot: true } } as any);

        await VersionService.getInstance().record({
            action: "update",
            parentHid: "Content__his__order.1",
            before: { name: "old" },
            after: { name: "new" },
            actor: "User.7",
        });

        expect(createMock).toHaveBeenCalled(); // light history still written
        expect(snapshotMock).not.toHaveBeenCalled(); // snapshot skipped
    });

    it("list reads system__versions newest-first", async () => {
        const getMock = jest.spyOn(ContentService.getInstance(), "get").mockResolvedValue({
            data: [{ cloneValues: () => ({ parent: "Content__his__order.1", action: "update" }) }],
            length: 1,
        } as any);

        const history = await VersionService.getInstance().list({ parent: { $eq: "Content__his__order.1" } });

        expect(getMock).toHaveBeenCalledWith("system", "versions", expect.objectContaining({ sort: { createdAt: -1 } }));
        expect(history).toEqual([{ parent: "Content__his__order.1", action: "update" }]);
    });

    it("reconstruct parses the matching snapshot (or latest)", async () => {
        jest.spyOn(VersionSnapshotService.getInstance(), "getForParent").mockResolvedValue([
            { version: "Content__system__versions.v2", snapshot: JSON.stringify({ name: "newest" }) },
            { version: "Content__system__versions.v1", snapshot: JSON.stringify({ name: "older" }) },
        ] as any);

        expect(await VersionService.getInstance().reconstruct("Content__his__order.1", "Content__system__versions.v1"))
            .toEqual({ name: "older" });
        expect(await VersionService.getInstance().reconstruct("Content__his__order.1"))
            .toEqual({ name: "newest" });
    });

    it("reconstruct returns undefined when there is no snapshot", async () => {
        jest.spyOn(VersionSnapshotService.getInstance(), "getForParent").mockResolvedValue([] as any);
        expect(await VersionService.getInstance().reconstruct("Content__his__order.1")).toBeUndefined();
    });
});
