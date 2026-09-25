import type { ISyncTable } from "../interfaces/interfaces.js";
import type { ITableHookDeriveInput, ITableHookPrepareContext, ITableHooksModule } from "./tableHooks.js";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import RunReport from "../sync/RunReport.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

function buildHashTable(): HashTable {
    return new HashTable({ dialect: "sqlite", storage: ":memory:" });
}

const definition: ISyncTable = {
    name: "things",
    serviceName: "memory",
    table: "THINGS",
    entity: "masterdata__things",
    hooks: "things.cjs",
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
            mapping: [
                { herp: "externalId", column: "ID", mandatory: true },
                { herp: "name", column: "NAME", mandatory: true },
            ],
        },
    },
};

describe("AdapterTable table hooks", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    function build(hooks: ITableHooksModule, seed: Array<Record<string, unknown>>) {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", seed);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}), { hooks });
        return { adapter, herp, table };
    }

    it("merges deriveValues output over the mapped values (hook wins)", async () => {
        const hooks: ITableHooksModule = {
            deriveValues: async ({ mapped }: ITableHookDeriveInput) => ({
                values: { name: `derived-${String(mapped.name)}`, extra: true },
            }),
        };
        const { herp, table } = build(hooks, [{ ID: 1, NAME: "a" }]);
        await table.init();
        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("done");

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("derived-a");
        expect(docs[0].values.extra).toBe(true);
    });

    it("skip: true drops the row without a write and counts hookSkips", async () => {
        const hooks: ITableHooksModule = {
            deriveValues: async ({ row }: ITableHookDeriveInput) =>
                Number(row.ID) === 1 ? { skip: true } : { values: {} },
        };
        const { herp, table } = build(hooks, [
            { ID: 1, NAME: "dropped" },
            { ID: 2, NAME: "kept" },
        ]);
        await table.init();
        const status = await table.syncAllToHerpStart();

        expect(status.hookSkips).toBe(1);
        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("kept");
    });

    it("dry run: hooks execute, nothing is written", async () => {
        const derive = jest.fn(async () => ({ values: { derived: true } }));
        const { herp, table } = build({ deriveValues: derive }, [{ ID: 1, NAME: "a" }]);
        const createSpy = jest.spyOn(herp, "create");
        await table.init();

        const status = await table.syncAllToHerpStart({ dryRun: true });
        expect(status.creates).toBe(1); // would-be create is counted
        expect(derive).toHaveBeenCalledTimes(1);
        expect(createSpy).not.toHaveBeenCalled();
        expect(herp.all("masterdata", "things")).toHaveLength(0);
    });

    it("prepareRun runs once per bulk run and its state reaches every deriveValues call", async () => {
        const prepare = jest.fn(async () => ({ marker: "state-1" }));
        const seenStates: unknown[] = [];
        const hooks: ITableHooksModule = {
            prepareRun: prepare,
            deriveValues: async ({ state }: ITableHookDeriveInput) => {
                seenStates.push(state);
                return { values: {} };
            },
        };
        const { table } = build(hooks, [
            { ID: 1, NAME: "a" },
            { ID: 2, NAME: "b" },
        ]);
        await table.init();

        await table.syncAllToHerpStart();
        expect(prepare).toHaveBeenCalledTimes(1);
        expect(seenStates).toEqual([{ marker: "state-1" }, { marker: "state-1" }]);

        // A second bulk run re-prepares (per-run facts like usage windows).
        await table.syncAllToHerpStart();
        expect(prepare).toHaveBeenCalledTimes(2);
    });

    it("hookParams reach prepareRun; without params the hook sees {}", async () => {
        const seenParams: Array<Record<string, unknown>> = [];
        const hooks: ITableHooksModule = {
            prepareRun: async (ctx: ITableHookPrepareContext) => {
                seenParams.push(ctx.params);
                return undefined;
            },
            deriveValues: async () => ({ values: {} }),
        };
        const { table } = build(hooks, [{ ID: 1, NAME: "a" }]);
        await table.init();

        await table.syncAllToHerpStart({ hookParams: { cutoffYears: 3 } });
        await table.syncAllToHerpStart();
        expect(seenParams).toEqual([{ cutoffYears: 3 }, {}]);
    });

    it("prepareRun context carries adapter, herp, engine and a scoped report sink", async () => {
        const report = new RunReport();
        let seen: ITableHookPrepareContext | undefined;
        const hooks: ITableHooksModule = {
            prepareRun: async (ctx: ITableHookPrepareContext) => {
                seen = ctx;
                ctx.report?.add({ kind: "custom", message: "prepared" });
                return undefined;
            },
            deriveValues: async () => ({ values: {} }),
        };
        const { adapter, herp, table } = build(hooks, [{ ID: 1, NAME: "a" }]);
        await table.init();
        await table.syncAllToHerpStart({ report });

        expect(seen?.adapter).toBe(adapter);
        expect(seen?.herp).toBe(herp);
        expect(typeof seen?.engine.clusterKeyForLabel).toBe("function");
        // The scoped sink records under the table name with rowId prepareRun.
        const dir = await import("node:os").then((os) => os.tmpdir());
        const path = await import("node:path");
        const fs = await import("node:fs/promises");
        const out = await fs.mkdtemp(path.join(dir, "integrator-hookreport-"));
        try {
            const written = await report.write(out);
            expect(written).toHaveLength(1);
            const content = await fs.readFile(written[0].path, "utf8");
            expect(content).toContain("prepareRun");
            expect(content).toContain("prepared");
        } finally {
            await fs.rm(out, { recursive: true, force: true });
        }
    });

    it("CDC single-item sync prepares lazily and reuses the state", async () => {
        const prepare = jest.fn(async () => ({ lazily: true }));
        const seenStates: unknown[] = [];
        const hooks: ITableHooksModule = {
            prepareRun: prepare,
            deriveValues: async ({ state }: ITableHookDeriveInput) => {
                seenStates.push(state);
                return { values: {} };
            },
        };
        const { table } = build(hooks, [
            { ID: 1, NAME: "a" },
            { ID: 2, NAME: "b" },
        ]);
        await table.init();

        await table.syncItemToHerp(1);
        await table.syncItemToHerp(2);
        expect(prepare).toHaveBeenCalledTimes(1);
        expect(seenStates).toEqual([{ lazily: true }, { lazily: true }]);
    });

    it("passes the existing raw herp doc into deriveValues on the update path", async () => {
        const seenExisting: Array<unknown> = [];
        const hooks: ITableHooksModule = {
            deriveValues: async ({ existing }: ITableHookDeriveInput) => {
                seenExisting.push(existing?.values.manual);
                return { values: {} };
            },
        };
        const { adapter, herp, table } = build(hooks, [{ ID: 1, NAME: "a" }]);
        await herp.create("masterdata", "things", { externalId: 1, manual: "keep-me" });
        await table.init();
        await table.syncAllToHerpStart();

        expect(seenExisting).toEqual(["keep-me"]);
        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        // untouched values survive the merge write
        expect(docs[0].values.manual).toBe("keep-me");
    });

    it("finds a soft-deleted existing doc by key and updates it instead of creating a duplicate", async () => {
        const hooks: ITableHooksModule = {
            deriveValues: async () => ({ values: { deleted: false } }),
        };
        const { herp, table } = build(hooks, [{ ID: 1, NAME: "renamed" }]);
        const original = await herp.create("masterdata", "things", { externalId: 1, name: "old", deleted: true });
        await table.init();
        await table.syncAllToHerpStart();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0]._hid).toBe(original._hid);
        expect(docs[0].values.name).toBe("renamed");
        expect(docs[0].values.deleted).toBe(false);
    });

    it("a failing prepareRun fails the bulk run loudly", async () => {
        const hooks: ITableHooksModule = {
            prepareRun: async () => {
                throw new Error("usage query exploded");
            },
            deriveValues: async () => ({ values: {} }),
        };
        const { herp, table } = build(hooks, [{ ID: 1, NAME: "a" }]);
        await table.init();
        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("error");
        expect(status.error).toContain("usage query exploded");
        expect(herp.all("masterdata", "things")).toHaveLength(0);
    });
});
