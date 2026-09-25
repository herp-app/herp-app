import type { ISyncTable } from "../interfaces/interfaces.js";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import RunReport from "../sync/RunReport.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

function buildHashTable(): HashTable {
    return new HashTable({ dialect: "sqlite", storage: ":memory:", logging: false } as never);
}

/**
 * createOnly (append-only targets, e.g. comments): no herp-side sync key, no
 * existing-document lookup or update — every unseen/changed source row
 * CREATES a document, idempotency rests solely on the hash table.
 */
describe("AdapterTable createOnly", () => {
    const notesDefinition: ISyncTable = {
        name: "articleNotes",
        serviceName: "memory",
        table: "NOTES",
        entity: "system__comments",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: "SELECT * FROM NOTES",
                        count: "SELECT COUNT(*) FROM NOTES",
                        id: "SELECT * FROM NOTES WHERE id = %id%",
                    },
                },
                keys: { column: "ID" },
                createOnly: true,
                mapping: [
                    { herp: "parent", column: "PARENT", mandatory: true },
                    { herp: "body", column: "TEXT", mandatory: true },
                ],
            },
        },
    };

    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("creates one document per source row and never updates", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("NOTES", [
            { ID: 1, PARENT: "Content__masterdata__productVariant.a", TEXT: "first" },
            { ID: 2, PARENT: "Content__masterdata__productVariant.a", TEXT: "second" },
            { ID: 3, PARENT: "Content__masterdata__productVariant.b", TEXT: "third" },
        ]);
        const herp = new InMemoryHerpClient();
        const updateSpy = jest.spyOn(herp, "update");
        const table = new AdapterTable(notesDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("done");
        expect(status.creates).toBe(3);
        expect(updateSpy).not.toHaveBeenCalled();

        const docs = herp.all("system", "comments");
        expect(docs).toHaveLength(3);
        // Two rows with the same parent both exist — no merge by any key.
        const onA = docs.filter((d) => String(d.values.parent).endsWith(".a"));
        expect(onA.map((d) => d.values.body).sort()).toEqual(["first", "second"]);
        await table.dispose();
    });

    it("skips unchanged rows via the hash table on the next run", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("NOTES", [{ ID: 1, PARENT: "Content__x.a", TEXT: "note" }]);
        const herp = new InMemoryHerpClient();
        const createSpy = jest.spyOn(herp, "create");
        const table = new AdapterTable(notesDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        await table.syncAllToHerpStart();
        expect(createSpy).toHaveBeenCalledTimes(1);

        const second = await table.syncAllToHerpStart();
        expect(createSpy).toHaveBeenCalledTimes(1);
        expect(second.skips).toBe(1);
        expect(herp.size("system", "comments")).toBe(1);
        await table.dispose();
    });

    it("a CHANGED source row creates an ADDITIONAL document (documented duplication)", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("NOTES", [{ ID: 1, PARENT: "Content__x.a", TEXT: "v1" }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(notesDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        adapter.rows("NOTES")[0].TEXT = "v2";
        await table.syncAllToHerpStart();

        const bodies = herp.all("system", "comments").map((d) => d.values.body).sort();
        expect(bodies).toEqual(["v1", "v2"]);
        await table.dispose();
    });

    it("dry run counts would-be creates without writing or baselining", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("NOTES", [{ ID: 1, PARENT: "Content__x.a", TEXT: "note" }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(notesDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const dry = await table.syncAllToHerpStart({ dryRun: true });
        expect(dry.creates).toBe(1);
        expect(herp.size("system", "comments")).toBe(0);

        // No hash baseline was recorded — the real run still creates.
        const real = await table.syncAllToHerpStart();
        expect(real.creates).toBe(1);
        expect(herp.size("system", "comments")).toBe(1);
        await table.dispose();
    });

    it("hooks deriveValues sees existing=undefined and can skip rows", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("NOTES", [
            { ID: 1, PARENT: "Content__x.a", TEXT: "keep" },
            { ID: 2, PARENT: "MISSING", TEXT: "drop" },
        ]);
        const herp = new InMemoryHerpClient();
        const seen: Array<unknown> = [];
        const definition: ISyncTable = JSON.parse(JSON.stringify(notesDefinition));
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}), {
            hooks: {
                async deriveValues({ row, existing }) {
                    seen.push(existing);
                    if (row.PARENT === "MISSING") return { skip: true };
                    return { values: { derived: true } };
                },
            },
        });
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.creates).toBe(1);
        expect(status.hookSkips).toBe(1);
        expect(seen).toEqual([undefined, undefined]);
        expect(herp.all("system", "comments")[0].values.derived).toBe(true);
        await table.dispose();
    });
});

/**
 * Concat aggregation (`aggregate.join` + `itemField`): child texts collapse
 * into ONE string on the parent instead of an array.
 */
describe("AdapterTable concat aggregation (join)", () => {
    const textsDefinition: ISyncTable = {
        name: "manufacturingTexts",
        serviceName: "memory",
        table: "TEXTS",
        entity: "masterdata__productVariant",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: "SELECT * FROM TEXTS",
                        count: "SELECT COUNT(*) FROM TEXTS",
                        id: "SELECT * FROM TEXTS WHERE id = %id%",
                        byGroup: "SELECT * FROM TEXTS WHERE BSA_ID = %value%",
                    },
                },
                keys: { herp: "averpId", column: "BSA_ID", herpField: "manufacturingText" },
                aggregate: {
                    groupBy: "BSA_ID",
                    sort: "ID",
                    keyFnc: "toNumber",
                    join: "\n\n",
                    itemField: "text",
                    item: [{ herp: "text", column: "TEXT", mandatory: true }],
                },
            },
        },
    };

    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    function fixture() {
        const adapter = new InMemoryAdapter();
        adapter.seed("TEXTS", [
            { ID: 2, BSA_ID: 10, TEXT: "second paragraph" },
            { ID: 1, BSA_ID: 10, TEXT: "first paragraph" },
            { ID: 3, BSA_ID: 20, TEXT: "single note" },
            { ID: 4, BSA_ID: 30, TEXT: "orphan" },
        ]);
        adapter.lookupImpl = (_query, params) =>
            adapter.rows("TEXTS").filter((r) => String(r.BSA_ID) === String(params.value));
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "productVariant", values: { averpId: 10, title: "V10", manufacturingText: "stale" } },
            { bundle: "masterdata", entity: "productVariant", values: { averpId: 20, title: "V20" } },
        ]);
        const valueFns = ValueFunctions.fromObject({ toNumber: (value: unknown) => Number(value) });
        return { adapter, herp, valueFns };
    }

    it("joins the sorted child texts into one parent string field", async () => {
        const { adapter, herp, valueFns } = fixture();
        const table = new AdapterTable(textsDefinition, adapter, herp, hashTable, valueFns);
        await table.init();

        const report = new RunReport();
        const status = await table.syncAllToHerpStart({ report });
        expect(status.status).toBe("done");
        expect(status.updates).toBe(2);

        const v10 = herp.all("masterdata", "productVariant").find((d) => d.values.averpId === 10);
        expect(v10?.values.manufacturingText).toBe("first paragraph\n\nsecond paragraph");
        expect(v10?.values.title).toBe("V10"); // untouched
        const v20 = herp.all("masterdata", "productVariant").find((d) => d.values.averpId === 20);
        expect(v20?.values.manufacturingText).toBe("single note");

        // group 30 has no parent -> parentMiss report + row error, no write.
        expect(status.rowErrors).toBe(1);
        await table.dispose();
    });

    it("drops child rows whose mandatory item value is missing but keeps the rest", async () => {
        const { adapter, herp, valueFns } = fixture();
        adapter.rows("TEXTS").find((r) => r.ID === 2)!.TEXT = null;
        const table = new AdapterTable(textsDefinition, adapter, herp, hashTable, valueFns);
        await table.init();

        await table.syncAllToHerpStart();
        const v10 = herp.all("masterdata", "productVariant").find((d) => d.values.averpId === 10);
        expect(v10?.values.manufacturingText).toBe("first paragraph");
        await table.dispose();
    });

    it("skips unchanged groups on the next run", async () => {
        const { adapter, herp, valueFns } = fixture();
        const table = new AdapterTable(textsDefinition, adapter, herp, hashTable, valueFns);
        await table.init();
        await table.syncAllToHerpStart();

        const updateSpy = jest.spyOn(herp, "update");
        const second = await table.syncAllToHerpStart();
        expect(updateSpy).not.toHaveBeenCalled();
        expect(second.skips).toBe(2);
        await table.dispose();
    });
});
