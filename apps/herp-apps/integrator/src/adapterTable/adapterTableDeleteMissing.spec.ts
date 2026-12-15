import type { ISyncTable } from "../interfaces/interfaces.js";
import type { HerpValues } from "../sync/HerpClient.js";
import type { IReportEntry } from "../sync/RunReport.js";
import type { ITableHooksModule } from "./tableHooks.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import RunReport from "../sync/RunReport.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of `sync.toHerp.deleteMissing`: after a complete bulk run the engine deletes the herp
 * records that carry the sync key but whose source row the run did not keep. Records without the key
 * stay, and so do records of rows that were unchanged, filter-skipped, in conflict or in error. A row a
 * hook drops counts as missing. Dry runs, probes, single-row syncs, failed runs, runs without rows and
 * runs with a row whose key cannot be read delete nothing. With a present query (every row still in the
 * source) the records of rows outside the run's window stay as well.
 */

const QUIET = { skipWorkflowTriggering: true };

function definition(toHerp: Partial<NonNullable<ISyncTable["sync"]["toHerp"]>> = {}): ISyncTable {
    return {
        name: "things",
        serviceName: "memory",
        table: "THINGS",
        entity: "masterdata__things",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: "SELECT * FROM THINGS",
                        count: "SELECT COUNT(*) FROM THINGS",
                        id: "SELECT * FROM THINGS WHERE id = %id%",
                    },
                },
                keys: { herp: "externalId", column: "ID" },
                deleteMissing: true,
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: "name", column: "NAME", mandatory: true },
                ],
                ...toHerp,
            },
        },
    };
}

/** The report entries of one kind that a run added. */
function entriesOf(add: jest.SpiedFunction<RunReport["add"]>, kind: string): Array<Omit<IReportEntry, "timestamp">> {
    return add.mock.calls.map((call) => call[0]).filter((entry) => entry.kind === kind);
}

describe("AdapterTable sync.toHerp.deleteMissing", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:" });
        await hashTable.init();
        jest.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(async () => {
        await hashTable.close();
        jest.restoreAllMocks();
    });

    function build(
        def: ISyncTable,
        rows: Array<Record<string, unknown>>,
        seed: HerpValues[],
        hooks?: ITableHooksModule,
    ) {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", rows);
        const herp = new InMemoryHerpClient(seed.map((values) => ({ bundle: "masterdata", entity: "things", values })));
        const table = new AdapterTable(def, adapter, herp, hashTable, ValueFunctions.fromObject({}), hooks ? { hooks } : {});
        return { adapter, herp, table };
    }

    /** Every stored record (soft-deleted ones included): its key, or its name when it has no key. */
    const names = (herp: InMemoryHerpClient) =>
        herp
            .all("masterdata", "things")
            .map((doc) => {
                const key = doc.values.externalId;
                return key === undefined || key === null || key === "" ? String(doc.values.name) : String(key);
            })
            .sort();

    const hidOf = (herp: InMemoryHerpClient, externalId: unknown) => {
        const doc = herp.all("masterdata", "things").find((d) => d.values.externalId === externalId);
        if (!doc) throw new Error(`fixture: no record ${String(externalId)}`);
        return doc._hid;
    };

    it("deletes a keyed record whose row is gone, keeps hand-made records, counts and reports it", async () => {
        const { herp, table } = build(definition(), [{ ID: 1, NAME: "one" }, { ID: 2, NAME: "two" }], [
            { externalId: 1, name: "old one" },
            { externalId: 3, name: "gone" },
            { name: "hand-made" },
            { externalId: null, name: "hand-made null" },
            { externalId: "", name: "hand-made empty" },
        ]);
        const gone = hidOf(herp, 3);
        await table.init();
        const report = new RunReport();
        const add = jest.spyOn(report, "add");

        const status = await table.syncAllToHerpStart({ report });

        expect(status.status).toBe("done");
        expect(status.deletes).toBe(1);
        expect(names(herp)).toEqual(["1", "2", "hand-made", "hand-made empty", "hand-made null"]);
        expect(entriesOf(add, "deleteMissing")).toEqual([
            expect.objectContaining({ table: "things", direction: "toHerp", rowId: "3", field: "externalId", value: gone }),
        ]);
    });

    it("keeps the records of unchanged rows (hash short-circuit) and deletes the one whose row left", async () => {
        const { adapter, herp, table } = build(definition(), [{ ID: 1, NAME: "one" }, { ID: 2, NAME: "two" }], []);
        await table.init();
        await table.syncAllToHerpStart();
        expect(names(herp)).toEqual(["1", "2"]);

        adapter.seed("THINGS", [{ ID: 1, NAME: "one" }]);
        const status = await table.syncAllToHerpStart();

        expect(status.skips).toBe(1);
        expect(status.deletes).toBe(1);
        expect(names(herp)).toEqual(["1"]);
    });

    it("keeps filter-skipped records, and protected records whose row is gone", async () => {
        const skip = { filter: { fields: { syncProtected: { $eq: true } } } };
        const { herp, table } = build(definition({ skip }), [{ ID: 1, NAME: "one" }], [
            { externalId: 1, name: "curated", syncProtected: true },
            { externalId: 2, name: "curated, row gone", syncProtected: true },
            { externalId: 3, name: "row gone" },
        ]);
        await table.init();

        const status = await table.syncAllToHerpStart();

        expect(status.filterSkips).toBe(1);
        expect(status.deletes).toBe(1);
        expect(names(herp)).toEqual(["1", "2"]);
    });

    it("deletes the record of a row a hook drops with skip: true", async () => {
        const hooks: ITableHooksModule = {
            deriveValues: async ({ row }) => (row.MOVED ? { skip: true } : undefined),
        };
        const { herp, table } = build(definition(), [{ ID: 1, NAME: "one" }, { ID: 2, NAME: "two", MOVED: true }], [
            { externalId: 2, name: "moved away" },
        ], hooks);
        await table.init();

        const status = await table.syncAllToHerpStart();

        expect(status.hookSkips).toBe(1);
        expect(status.deletes).toBe(1);
        expect(names(herp)).toEqual(["1"]);
    });

    it("keeps the record of a row a hook drops with skip: true and keep: true", async () => {
        const hooks: ITableHooksModule = {
            deriveValues: async ({ row }) => {
                if (row.LATER) return { skip: true, keep: true };
                if (row.MOVED) return { skip: true };
                return undefined;
            },
        };
        const { herp, table } = build(definition(), [
            { ID: 1, NAME: "one" },
            { ID: 2, NAME: "two", LATER: true },
            { ID: 3, NAME: "three", MOVED: true },
        ], [
            { externalId: 2, name: "variant not in herp yet" },
            { externalId: 3, name: "moved away" },
        ], hooks);
        await table.init();
        const update = jest.spyOn(herp, "update");

        const status = await table.syncAllToHerpStart();

        expect(status.hookSkips).toBe(2);
        expect(status.deletes).toBe(1);
        expect(update).not.toHaveBeenCalled();
        expect(names(herp)).toEqual(["1", "2"]);
    });

    it("keeps the records of rows that end in a row error or a conflict", async () => {
        const { adapter, herp, table } = build(definition(), [{ ID: 1, NAME: "one" }, { ID: 2, NAME: "two" }], []);
        await table.init();
        await table.syncAllToHerpStart();

        // Row 1: both sides change -> conflict (default policy skip). Row 2: mandatory miss -> row error.
        await herp.update(hidOf(herp, 1), { name: "edited in herp" });
        adapter.seed("THINGS", [{ ID: 1, NAME: "edited in source" }, { ID: 2 }]);
        const status = await table.syncAllToHerpStart();

        expect(status.conflicts).toBe(1);
        expect(status.rowErrors).toBe(1);
        expect(status.deletes ?? 0).toBe(0);
        expect(names(herp)).toEqual(["1", "2"]);
    });

    it("never deletes in a dry run, a probe or a run without the hash short-circuit", async () => {
        const { herp, table } = build(definition(), [{ ID: 1, NAME: "one" }], [{ externalId: 3, name: "gone" }]);
        await table.init();
        const remove = jest.spyOn(herp, "delete");

        await table.syncAllToHerpStart({ dryRun: true });
        await table.syncAllToHerpStart({ dryRun: true, skipHashShortcut: true });
        const status = await table.syncAllToHerpStart({ skipHashShortcut: true });

        expect(remove).not.toHaveBeenCalled();
        expect(status.deletes ?? 0).toBe(0);
        expect(names(herp)).toEqual(["1", "3"]);
    });

    it("never deletes in a single-row sync", async () => {
        const { herp, table } = build(definition(), [{ ID: 1, NAME: "one" }], [{ externalId: 3, name: "gone" }]);
        await table.init();

        await table.syncItemToHerp(1);

        expect(names(herp)).toEqual(["1", "3"]);
    });

    it("never deletes after a run that ended with an error", async () => {
        const { adapter, herp, table } = build(definition(), [{ ID: 1, NAME: "one" }], [{ externalId: 3, name: "gone" }]);
        adapter.pageAll = async () => {
            throw new Error("connection lost");
        };
        await table.init();

        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("error");
        expect(names(herp)).toEqual(["3"]);
    });

    it("deletes nothing after a run without source rows and reports why", async () => {
        const { herp, table } = build(definition(), [], [{ externalId: 3, name: "kept" }]);
        await table.init();
        const report = new RunReport();
        const add = jest.spyOn(report, "add");

        const status = await table.syncAllToHerpStart({ report });

        expect(status.status).toBe("done");
        expect(status.deletes ?? 0).toBe(0);
        expect(names(herp)).toEqual(["3"]);
        expect(entriesOf(add, "deleteMissingSkipped")).toEqual([
            expect.objectContaining({ table: "things", message: expect.stringContaining("no source rows") }),
        ]);
    });

    it("deletes nothing when a row's key cannot be read, and reports why", async () => {
        const { herp, table } = build(definition(), [{ ID: 1, NAME: "one" }, { NAME: "no id" }], [
            { externalId: 3, name: "kept" },
        ]);
        await table.init();
        const report = new RunReport();
        const add = jest.spyOn(report, "add");

        const status = await table.syncAllToHerpStart({ report });

        expect(status.deletes ?? 0).toBe(0);
        expect(names(herp)).toEqual(["1", "3"]);
        expect(entriesOf(add, "deleteMissingSkipped")).toEqual([
            expect.objectContaining({ message: expect.stringContaining("1 row") }),
        ]);
    });

    it("deletes through the quiet writer in a run without workflows, and normally otherwise", async () => {
        const { adapter, herp, table } = build(definition(), [{ ID: 1, NAME: "one" }], [
            { externalId: 3, name: "gone" },
            { externalId: 4, name: "gone later" },
        ]);
        const quietGone = hidOf(herp, 3);
        await table.init();
        const remove = jest.spyOn(herp, "delete");

        adapter.seed("THINGS", [{ ID: 1, NAME: "one" }, { ID: 4, NAME: "four" }]);
        await table.syncAllToHerpStart(QUIET);
        const normalGone = hidOf(herp, 4);
        adapter.seed("THINGS", [{ ID: 1, NAME: "one" }]);
        await table.syncAllToHerpStart();

        expect(remove.mock.calls).toEqual([
            [quietGone, QUIET],
            [normalGone],
        ]);
    });

    it("pages through every herp record and leaves soft-deleted ones alone", async () => {
        const seed: HerpValues[] = [];
        for (let id = 1; id <= 1203; id++) seed.push({ externalId: id, name: `record ${id}` });
        seed.push({ externalId: 5000, name: "soft-deleted", deleted: true });
        const { herp, table } = build(definition(), [
            { ID: 1, NAME: "one" },
            { ID: 600, NAME: "six hundred" },
            { ID: 1203, NAME: "last" },
        ], seed);
        const softDeleted = hidOf(herp, 5000);
        await table.init();
        const remove = jest.spyOn(herp, "delete");

        const status = await table.syncAllToHerpStart();

        expect(status.deletes).toBe(1200);
        expect(remove.mock.calls.some((call) => call[0] === softDeleted)).toBe(false);
        expect(names(herp)).toEqual(["1", "1203", "5000", "600"]);
    });

    describe("with sources.main.present (the rows still in the source, beyond the run's window)", () => {
        const PRESENT = "SELECT ID FROM THINGS_EVER";
        const presentDefinition = (): ISyncTable =>
            definition({
                sources: {
                    main: {
                        all: "SELECT * FROM THINGS",
                        count: "SELECT COUNT(*) FROM THINGS",
                        id: "SELECT * FROM THINGS WHERE id = %id%",
                        present: PRESENT,
                    },
                },
            });

        it("keeps the records of rows the present query lists outside the window and deletes the others", async () => {
            const { adapter, herp, table } = build(presentDefinition(), [{ ID: 1, NAME: "one" }], [
                { externalId: 2, name: "older than the window" },
                { externalId: 3, name: "gone" },
            ]);
            const lookup = jest.fn((query: string, _params: Record<string, unknown>) => (query === PRESENT ? [{ ID: 1 }, { ID: 2 }] : []));
            adapter.lookupImpl = lookup;
            await table.init();

            const status = await table.syncAllToHerpStart();

            expect(lookup).toHaveBeenCalledWith(PRESENT, {});
            expect(status.deletes).toBe(1);
            expect(names(herp)).toEqual(["1", "2"]);
        });

        it("still deletes the record of a row a hook drops in the window, though the present query lists it", async () => {
            const hooks: ITableHooksModule = {
                deriveValues: async ({ row }) => (row.MOVED ? { skip: true } : undefined),
            };
            const { adapter, herp, table } = build(presentDefinition(), [{ ID: 1, NAME: "one" }, { ID: 2, NAME: "two", MOVED: true }], [
                { externalId: 2, name: "moved away" },
            ], hooks);
            adapter.lookupImpl = () => [{ ID: 1 }, { ID: 2 }];
            await table.init();

            const status = await table.syncAllToHerpStart();

            expect(status.deletes).toBe(1);
            expect(names(herp)).toEqual(["1"]);
        });

        it("deletes nothing when the present query lists no row, and reports why", async () => {
            const { adapter, herp, table } = build(presentDefinition(), [{ ID: 1, NAME: "one" }], [{ externalId: 3, name: "kept" }]);
            adapter.lookupImpl = () => [];
            await table.init();
            const report = new RunReport();
            const add = jest.spyOn(report, "add");

            const status = await table.syncAllToHerpStart({ report });

            expect(status.deletes ?? 0).toBe(0);
            expect(names(herp)).toEqual(["1", "3"]);
            expect(entriesOf(add, "deleteMissingSkipped")).toEqual([
                expect.objectContaining({ message: expect.stringContaining("present query") }),
            ]);
        });

        it("deletes nothing when a row of the present query has no readable key, and reports why", async () => {
            const { adapter, herp, table } = build(presentDefinition(), [{ ID: 1, NAME: "one" }], [{ externalId: 3, name: "kept" }]);
            adapter.lookupImpl = () => [{ ID: 1 }, { NAME: "no id" }];
            await table.init();
            const report = new RunReport();
            const add = jest.spyOn(report, "add");

            const status = await table.syncAllToHerpStart({ report });

            expect(status.deletes ?? 0).toBe(0);
            expect(names(herp)).toEqual(["1", "3"]);
            expect(entriesOf(add, "deleteMissingSkipped")).toEqual([
                expect.objectContaining({ message: expect.stringContaining("1 row") }),
            ]);
        });
    });

    it("deletes nothing when the table does not set deleteMissing", async () => {
        const { herp, table } = build(definition({ deleteMissing: undefined }), [{ ID: 1, NAME: "one" }], [
            { externalId: 3, name: "gone" },
        ]);
        await table.init();

        const status = await table.syncAllToHerpStart();

        expect(status.deletes ?? 0).toBe(0);
        expect(names(herp)).toEqual(["1", "3"]);
    });
});
