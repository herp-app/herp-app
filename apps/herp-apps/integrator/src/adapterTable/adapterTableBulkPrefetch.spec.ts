import type { ISyncTable } from "../interfaces/interfaces.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * Bulk runs prefetch the target entity ONCE (active + soft-deleted, keyed by
 * the herp-side sync key) and take the write response as hash baseline —
 * one request per row instead of key lookup + update + re-fetch.
 */

function buildHashTable(): HashTable {
    return new HashTable({ dialect: "sqlite", storage: ":memory:" });
}

const definition: ISyncTable = {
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
            mapping: [
                { herp: "externalId", column: "ID", mandatory: true },
                { herp: "name", column: "NAME", mandatory: true },
            ],
        },
    },
};

describe("AdapterTable bulk prefetch of target documents", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    function build(seed: Array<Record<string, unknown>>) {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", seed);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        return { adapter, herp, table };
    }

    it("serves existing documents (incl. soft-deleted) from one prefetch — no lookup per row, no re-fetch", async () => {
        const { herp, table } = build([
            { ID: 1, NAME: "one" },
            { ID: 2, NAME: "two" },
            { ID: 3, NAME: "three" },
        ]);
        await herp.create("masterdata", "things", { externalId: 1, name: "old one" });
        await herp.create("masterdata", "things", { externalId: 2, name: "old two", deleted: true });
        const listRaw = jest.spyOn(herp, "listRaw");
        const get = jest.spyOn(herp, "get");
        await table.init();

        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("done");
        expect(status.updates).toBe(2);
        expect(status.creates).toBe(1);
        // Two paged lists (active, soft-deleted) for the whole run — and not
        // a single lookup per row afterwards.
        expect(listRaw).toHaveBeenCalledTimes(2);
        expect(get).not.toHaveBeenCalled();
        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(3); // the soft-deleted one was updated, not duplicated
        expect(docs.find((d) => d.values.externalId === 2)?.values.name).toBe("two");
    });

    it("sees documents created earlier in the same run (map kept current)", async () => {
        // Two source rows share a key: the second must UPDATE the document the
        // first created, which only works when the prefetch map learns writes.
        const { herp, table } = build([
            { ID: 7, NAME: "first" },
            { ID: 7, NAME: "second" },
        ]);
        await table.init();
        await table.syncAllToHerpStart();
        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("second");
    });

    it("single-row syncs (outside a bulk run) still look the document up per row", async () => {
        const { herp, table } = build([{ ID: 1, NAME: "one" }]);
        await herp.create("masterdata", "things", { externalId: 1, name: "old one" });
        const listRaw = jest.spyOn(herp, "listRaw");
        await table.init();

        await table.syncItemToHerp("1");

        expect(listRaw).toHaveBeenCalled();
        expect(herp.all("masterdata", "things")[0].values.name).toBe("one");
    });
});
