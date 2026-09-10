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
import MongoAdapter from "../../adapters/MongoAdapter.js";
import type { IEntity, IFieldChange } from "herp-types";
import type { IVersion } from "./VersionService.js";
import type ContentSchema from "../content/ContentSchema.js";
import type Content from "../content/Content.js";
import type Entity from "../entities/Entity.js";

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

/**
 * Squashing against an in-memory version store: `create` appends what was
 * built, `list` answers newest-first from it and `_deleteVersions` removes
 * from it — so consecutive `record` calls see each other's outcome exactly
 * as they would against the database.
 */
describe("VersionService.record squashing", () => {

    const PARENT = "Content__his__order.1";
    const MINUTE = 60_000;

    let stored: IVersion[];
    let deleted: string[];
    let snapshotMock: ReturnType<typeof jest.spyOn>;
    let entityMock: ReturnType<typeof jest.spyOn>;

    const update = (after: Record<string, unknown>, before: Record<string, unknown>, actor: string | undefined = "User.7") =>
        VersionService.getInstance().record({ action: "update", parentHid: PARENT, before, after, actor });

    const changesOf = (version: IVersion): IFieldChange[] => JSON.parse(version.changes) as IFieldChange[];

    /** An entity definition carrying only the version settings under test. */
    const entityWith = (values: Partial<IEntity>): Entity => ({ values } as unknown as Entity);

    /** Pretend the newest stored version was written `ms` ago. */
    const ageNewest = (ms: number) => {
        stored[0].createdAt = new Date(Date.now() - ms);
    };

    beforeEach(() => {
        stored = [];
        deleted = [];
        let counter = 0;
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: (values: Record<string, unknown>) => ({ ...values }) } as unknown as ContentSchema);
        jest.spyOn(ContentService.getInstance(), "create").mockImplementation(async (content) => {
            const version = { ...(content as unknown as IVersion), _hid: `Content__system__versions.v${++counter}` } as IVersion;
            stored.unshift(version);
            return version as unknown as Content;
        });
        jest.spyOn(VersionService.getInstance(), "list").mockImplementation(async () =>
            [...stored].sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime()));
        jest.spyOn(MongoAdapter.getInstance(), "deleteDocumentHardById").mockImplementation(async (_collection, id) => {
            deleted.push(id);
            stored = stored.filter((version) => !String(version._hid).endsWith(`.${id}`));
        });
        jest.spyOn(VersionSnapshotService.getInstance(), "deleteForVersions").mockResolvedValue(undefined);
        snapshotMock = jest.spyOn(VersionSnapshotService.getInstance(), "write").mockResolvedValue(undefined);
        entityMock = jest.spyOn(EntityService.getInstance(), "getEntityByName").mockReturnValue(undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("collapses consecutive updates by the same actor inside the default window into one version carrying the whole edit", async () => {
        await update({ name: "b", amount: 1 }, { name: "a", amount: 1 });
        await update({ name: "c", amount: 2 }, { name: "b", amount: 1 });

        expect(stored).toHaveLength(1);
        expect(deleted).toEqual(["v1"]);
        expect(changesOf(stored[0])).toEqual([
            { path: "name", before: "a", after: "c" },
            { path: "amount", before: 1, after: 2 },
        ]);
        // The surviving snapshot is the one of the LAST save.
        expect(snapshotMock).toHaveBeenCalledTimes(2);
        const lastSnapshot = snapshotMock.mock.calls[1][0] as { snapshot: string; version: string };
        expect(JSON.parse(lastSnapshot.snapshot)).toEqual({ name: "c", amount: 2 });
        expect(lastSnapshot.version).toBe(String(stored[0]._hid));
    });

    it("keeps two versions when the previous one is older than the window", async () => {
        await update({ name: "b" }, { name: "a" });
        ageNewest(11 * MINUTE);
        await update({ name: "c" }, { name: "b" });

        expect(stored).toHaveLength(2);
        expect(deleted).toEqual([]);
    });

    it("never squashes a version of a different actor", async () => {
        await update({ name: "b" }, { name: "a" }, "User.7");
        await update({ name: "c" }, { name: "b" }, "User.8");

        expect(stored).toHaveLength(2);
        expect(deleted).toEqual([]);
    });

    it("compares the actor by id part, so a populated createdBy still matches", async () => {
        await update({ name: "b" }, { name: "a" });
        (stored[0] as unknown as Record<string, unknown>).createdBy = { _hid: "User.7", name: "Seven" };
        await update({ name: "c" }, { name: "b" });

        expect(stored).toHaveLength(1);
        expect(deleted).toEqual(["v1"]);
    });

    it("does not squash across a create — only the newest update is squashable", async () => {
        await VersionService.getInstance().record({ action: "create", parentHid: PARENT, after: { name: "a" }, actor: "User.7" });
        await update({ name: "b" }, { name: "a" });

        expect(stored).toHaveLength(2);
        expect(deleted).toEqual([]);
    });

    it("lets the entity setting override the default window", async () => {
        entityMock.mockReturnValue(entityWith({ versionSquashWindowMinutes: 2 }));

        await update({ name: "b" }, { name: "a" });
        ageNewest(3 * MINUTE); // inside the 10 min default, outside the entity's 2 min
        await update({ name: "c" }, { name: "b" });
        expect(stored).toHaveLength(2);

        ageNewest(1 * MINUTE);
        await update({ name: "d" }, { name: "c" });
        expect(stored).toHaveLength(2);
        expect(deleted).toEqual(["v2"]);
    });

    it("never squashes when the entity sets the window to 0", async () => {
        entityMock.mockReturnValue(entityWith({ versionSquashWindowMinutes: 0 }));

        await update({ name: "b" }, { name: "a" });
        await update({ name: "c" }, { name: "b" });

        expect(stored).toHaveLength(2);
        expect(deleted).toEqual([]);
    });

    it("lets a registered resolver claim the parent before entity setting and default apply", async () => {
        entityMock.mockReturnValue(entityWith({ versionSquashWindowMinutes: 30 }));
        const resolver = async () => 0;
        VersionService.getInstance().registerSquashWindowResolver(resolver);
        try {
            await update({ name: "b" }, { name: "a" });
            await update({ name: "c" }, { name: "b" });
        } finally {
            VersionService.getInstance().unregisterSquashWindowResolver(resolver);
        }

        expect(stored).toHaveLength(2);
        expect(deleted).toEqual([]);
    });

    it("disableVersion still wins: nothing is written, nothing is squashed", async () => {
        entityMock.mockReturnValue(entityWith({ disableVersion: true, versionSquashWindowMinutes: 5 }));

        await update({ name: "b" }, { name: "a" });
        await update({ name: "c" }, { name: "b" });

        expect(stored).toHaveLength(0);
        expect(snapshotMock).not.toHaveBeenCalled();
    });

    it("serialises near-simultaneous saves of one parent so the second still squashes the first", async () => {
        const first = update({ name: "b" }, { name: "a" });
        const second = update({ name: "c" }, { name: "b" });
        await Promise.all([first, second]);

        expect(stored).toHaveLength(1);
        expect(deleted).toEqual(["v1"]);
        expect(changesOf(stored[0])).toEqual([{ path: "name", before: "a", after: "c" }]);
    });

    it("a failed write does not block the writes queued behind it", async () => {
        const createMock = jest.spyOn(ContentService.getInstance(), "create");
        createMock.mockRejectedValueOnce(new Error("boom"));

        const first = update({ name: "b" }, { name: "a" });
        const second = update({ name: "c" }, { name: "b" });
        await expect(first).rejects.toThrow("boom");
        await expect(second).resolves.toBeUndefined();

        expect(stored).toHaveLength(1);
    });
});
