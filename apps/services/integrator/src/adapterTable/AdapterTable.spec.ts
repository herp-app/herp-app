import type { ISyncTable } from "../interfaces/interfaces.js";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import AdapterTable, { describeError } from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

function buildHashTable(): HashTable {
    return new HashTable({ dialect: "sqlite", storage: ":memory:", logging: false } as any);
}

const baseDefinition: ISyncTable = {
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
                { herp: "qty", column: "QTY" }, // numeric, allow 0
            ],
        },
    },
};

describe("AdapterTable.syncAllToHerpStart", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("creates herp documents for every source row", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [
            { ID: 1, NAME: "a", QTY: 0 },
            { ID: 2, NAME: "b", QTY: 5 },
        ]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("done");
        expect(status.processedElements).toBe(2);

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(2);
        const ids = docs.map((d) => d.values.externalId).sort();
        expect(ids).toEqual([1, 2]);
        // qty=0 must be preserved (falsy-value regression)
        expect(docs.find((d) => d.values.externalId === 1)?.values.qty).toBe(0);
    });

    it("skips writing when the source row hasn't changed", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "a", QTY: 1 }]);
        const herp = new InMemoryHerpClient();
        const createSpy = jest.spyOn(herp, "create");
        const updateSpy = jest.spyOn(herp, "update");

        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        await table.syncAllToHerpStart();
        expect(createSpy).toHaveBeenCalledTimes(1);

        await table.syncAllToHerpStart();
        // Second pass: identical data → no further writes.
        expect(createSpy).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledTimes(0);
    });

    it("merges existing herp values instead of overwriting", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "a", QTY: 1 }]);
        const herp = new InMemoryHerpClient([
            {
                bundle: "masterdata",
                entity: "things",
                values: { externalId: 1, name: "old", note: "kept" },
            },
        ]);
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("a"); // updated
        expect(docs[0].values.note).toBe("kept"); // preserved
    });

    it("treats empty-string source columns as absent (so defaultData wins)", async () => {
        // Mapping has no mandatory streetNumber and source delivers "". hERP
        // rejects empty strings, so the empty value must be replaced by the
        // toHerp.defaultData entry on create.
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
                    defaultData: { streetNumber: "-" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        { herp: "name", column: "NAME", mandatory: true },
                        { herp: "streetNumber", column: "STREET_NUMBER" },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "Acme", STREET_NUMBER: "" }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.streetNumber).toBe("-");
    });

    it("preserves existing herp values when source delivers empty strings on update", async () => {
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
                        { herp: "streetNumber", column: "STREET_NUMBER" },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "Acme", STREET_NUMBER: "" }]);
        const herp = new InMemoryHerpClient([
            {
                bundle: "masterdata",
                entity: "things",
                values: { externalId: 1, name: "Old", streetNumber: "42" },
            },
        ]);
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("Acme"); // updated from source
        expect(docs[0].values.streetNumber).toBe("42"); // not overwritten with ""
    });

    it("skips rows missing a mandatory field", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [
            { ID: 1, NAME: "a", QTY: 1 },
            { ID: 2, QTY: 2 }, // NAME missing → mandatory
        ]);
        const herp = new InMemoryHerpClient();
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();
        expect(herp.size("masterdata", "things")).toBe(1);
        warn.mockRestore();
    });

    it("propagates source-side change events into herp", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "first", QTY: 1 }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        // Now mutate a row and emit a change.
        adapter.rows("THINGS")[0].NAME = "second";
        adapter.emit("THINGS", "1");
        await table.drainPendingChanges();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("second");
    });
});

describe("describeError", () => {
    it("extracts the response body from an axios-shaped 400", () => {
        const err = {
            message: "Request failed with status code 400",
            response: {
                status: 400,
                data: { error: "missing field 'sku'" },
            },
        };
        expect(describeError(err)).toBe(`HTTP 400 — {"error":"missing field 'sku'"}`);
    });

    it("falls back to message when no response info is present", () => {
        expect(describeError(new Error("boom"))).toBe("boom");
    });

    it("renders string response bodies verbatim", () => {
        const err = {
            response: { status: 422, data: "validation failed" },
        };
        expect(describeError(err)).toBe("HTTP 422 — validation failed");
    });
});

describe("AdapterTable error reporting", () => {
    let hashTable: any;
    beforeEach(async () => {
        const ht = await import("../sync/HashTable.js");
        hashTable = new ht.default({ dialect: "sqlite", storage: ":memory:", logging: false } as any);
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("records row-level failures with the response body and payload", async () => {
        const { default: InMemoryAdapter } = await import("../adapter/InMemoryAdapter.js");
        const { InMemoryHerpClient } = await import("../sync/InMemoryHerpClient.js");
        const { ValueFunctions } = await import("../transformers/valueFnc.js");

        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [
            { ID: 1, NAME: "ok", QTY: 1 },
            { ID: 2, NAME: "bad", QTY: 2 },
        ]);

        const herp = new InMemoryHerpClient();
        // Make the second create call fail like a real herp axios response.
        const realCreate = herp.create.bind(herp);
        let calls = 0;
        herp.create = (async (bundle: string, entity: string, values: any) => {
            calls++;
            if (calls === 2) {
                throw {
                    message: "Request failed with status code 400",
                    response: { status: 400, data: { error: "missing 'minQty'" } },
                };
            }
            return realCreate(bundle, entity, values);
        }) as any;

        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        const status = table.status();
        expect(status.rowErrors).toBe(1);
        expect(status.rowErrorSamples).toHaveLength(1);
        expect(status.rowErrorSamples?.[0]).toEqual(
            expect.objectContaining({
                id: "2",
                reason: expect.stringContaining("HTTP 400"),
                payload: expect.objectContaining({ externalId: 2, name: "bad", qty: 2 }),
            }),
        );
        warn.mockRestore();
    });
});

describe("AdapterTable.syncItemToTable (fromHerp)", () => {
    const fromHerpDefinition: ISyncTable = {
        name: "things",
        serviceName: "memory",
        table: "THINGS",
        entity: "masterdata__things",
        sync: {
            fromHerp: {
                destination: {
                    update: "UPDATE THINGS SET %fields% WHERE id = %id%",
                    insert: "INSERT INTO THINGS (%fields%) VALUES (%fieldValues%)",
                    exists: "SELECT * FROM THINGS WHERE id = %id%",
                },
                sources: { main: { entity: "masterdata__things" } },
                keys: { herp: "externalId", column: "ID" },
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: "name", column: "NAME", mandatory: true },
                ],
            },
        },
    };

    it("inserts when no matching row exists", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", []);
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        await hashTable.init();

        const table = new AdapterTable(
            fromHerpDefinition,
            adapter,
            herp,
            hashTable,
            ValueFunctions.fromObject({}),
        );
        await table.init();

        await table.syncItemToTable({ externalId: 42, name: "Alice" });
        expect(adapter.rows("THINGS")).toEqual([{ ID: 42, NAME: "Alice" }]);
        await hashTable.close();
    });

    it("updates when the row exists", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 42, NAME: "Old" }]);
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        await hashTable.init();

        const table = new AdapterTable(
            fromHerpDefinition,
            adapter,
            herp,
            hashTable,
            ValueFunctions.fromObject({}),
        );
        await table.init();

        await table.syncItemToTable({ externalId: 42, name: "New" });
        expect(adapter.rows("THINGS")[0].NAME).toBe("New");
        await hashTable.close();
    });

    it("refuses to construct when adapter is read-only", () => {
        const adapter = new InMemoryAdapter();
        // override capabilities just for this assertion
        (adapter as any).capabilities = { read: true, write: false, changeFeed: false };
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        expect(
            () =>
                new AdapterTable(
                    fromHerpDefinition,
                    adapter,
                    herp,
                    hashTable,
                    ValueFunctions.fromObject({}),
                ),
        ).toThrow(/read-only/);
    });
});
