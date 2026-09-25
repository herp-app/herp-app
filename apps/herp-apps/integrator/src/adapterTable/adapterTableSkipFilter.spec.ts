import type { ISyncTable } from "../interfaces/interfaces.js";
import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * `sync.toHerp.skip.filter`: rows whose EXISTING herp record matches the
 * filter are never written — the manual-curation guard. Bulk runs prefetch
 * the matching keys once; single-row (CDC) syncs ask herp per row. Skipped
 * rows get no hash baseline, so clearing the flag makes them sync again.
 */

function buildHashTable(): HashTable {
    return new HashTable({ dialect: "sqlite", storage: ":memory:" });
}

const SKIP = { filter: { fields: { syncProtected: { $eq: true } } } };

const rowDefinition: ISyncTable = {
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
            skip: SKIP,
            mapping: [
                { herp: "externalId", column: "ID", mandatory: true },
                { herp: "name", column: "NAME", mandatory: true },
            ],
        },
    },
};

const groupDefinition: ISyncTable = {
    name: "tiers",
    serviceName: "memory",
    table: "TIERS",
    entity: "masterdata__things",
    sync: {
        toHerp: {
            sources: {
                main: {
                    all: "SELECT * FROM TIERS",
                    count: "SELECT COUNT(*) FROM TIERS",
                    id: "SELECT * FROM TIERS WHERE id = %id%",
                    byGroup: "SELECT * FROM TIERS WHERE PARENT = %value%",
                },
            },
            keys: { herp: "externalId", column: "PARENT", herpField: "tiers" },
            skip: SKIP,
            aggregate: {
                groupBy: "PARENT",
                item: [{ herp: "qty", column: "QTY", mandatory: true }],
            },
        },
    },
};

describe("AdapterTable sync.toHerp.skip.filter", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    async function seedHerp(herp: InMemoryHerpClient) {
        await herp.create("masterdata", "things", { externalId: 1, name: "curated", syncProtected: true });
        await herp.create("masterdata", "things", { externalId: 2, name: "stale" });
    }

    function build(definition: ISyncTable, table: string, seed: Array<Record<string, unknown>>) {
        const adapter = new InMemoryAdapter();
        adapter.seed(table, seed);
        const herp = new InMemoryHerpClient();
        const adapterTable = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        return { adapter, herp, table: adapterTable };
    }

    it("bulk run: skips rows whose herp record matches, writes the others, counts filterSkips", async () => {
        const { herp, table } = build(rowDefinition, "THINGS", [
            { ID: 1, NAME: "from-source" },
            { ID: 2, NAME: "from-source" },
            { ID: 3, NAME: "new" },
        ]);
        await seedHerp(herp);
        await table.init();
        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("done");
        expect(status.filterSkips).toBe(1);
        const byId = new Map(herp.all("masterdata", "things").map((d) => [d.values.externalId, d.values]));
        expect(byId.get(1)?.name).toBe("curated");
        expect(byId.get(2)?.name).toBe("from-source");
        expect(byId.get(3)?.name).toBe("new");
    });

    it("leaves no baseline for a skipped row: clearing the flag makes it sync on the next run", async () => {
        const { herp, table } = build(rowDefinition, "THINGS", [{ ID: 1, NAME: "from-source" }]);
        await seedHerp(herp);
        await table.init();
        await table.syncAllToHerpStart();
        expect(herp.all("masterdata", "things").find((d) => d.values.externalId === 1)?.values.name).toBe("curated");

        const curated = herp.all("masterdata", "things").find((d) => d.values.externalId === 1);
        if (!curated) throw new Error("fixture");
        await herp.update(curated._hid, { ...curated.values, syncProtected: false });
        const status = await table.syncAllToHerpStart();

        expect(status.filterSkips ?? 0).toBe(0);
        expect(herp.all("masterdata", "things").find((d) => d.values.externalId === 1)?.values.name).toBe("from-source");
    });

    it("single-row sync (CDC path) asks herp per row and skips a protected record", async () => {
        const { herp, table } = build(rowDefinition, "THINGS", [
            { ID: 1, NAME: "from-source" },
            { ID: 2, NAME: "from-source" },
        ]);
        await seedHerp(herp);
        await table.init();

        await table.syncItemToHerp("1");
        await table.syncItemToHerp("2");

        const byId = new Map(herp.all("masterdata", "things").map((d) => [d.values.externalId, d.values]));
        expect(byId.get(1)?.name).toBe("curated");
        expect(byId.get(2)?.name).toBe("from-source");
        expect(table.status().filterSkips).toBe(1);
    });

    it("aggregate groups: a protected parent keeps its array", async () => {
        const { adapter, herp, table } = build(groupDefinition, "TIERS", [
            { ID: 10, PARENT: 1, QTY: 5 },
            { ID: 11, PARENT: 2, QTY: 7 },
        ]);
        // Group rows are fetched through the `byGroup` lookup (%value% = group key).
        adapter.lookupImpl = (_query, params) =>
            adapter.rows("TIERS").filter((r) => String(r.PARENT) === String(params.value));
        // Group keys reach the parent lookup as trimmed STRINGS (no keyFnc
        // configured), so the parents carry string keys here.
        await herp.create("masterdata", "things", { externalId: "1", name: "curated", syncProtected: true, tiers: [{ qty: 99 }] });
        await herp.create("masterdata", "things", { externalId: "2", name: "stale", tiers: [] });
        await table.init();
        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("done");
        expect(status.rowErrors ?? 0).toBe(0);
        expect(status.filterSkips).toBe(1);
        const byId = new Map(herp.all("masterdata", "things").map((d) => [d.values.externalId, d.values]));
        expect(byId.get("1")?.tiers).toEqual([{ qty: 99 }]);
        expect(byId.get("2")?.tiers).toEqual([{ qty: 7 }]);
    });
});
