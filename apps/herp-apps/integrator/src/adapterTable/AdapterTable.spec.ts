import type { ISyncTable } from "../interfaces/interfaces.js";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import AdapterTable, { describeError } from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Unit tests of AdapterTable against an in-memory adapter and herp client: row sync, conflicts,
 * dry runs and the child-table aggregation (nested target path and parentValues included).
 */

/** An in-memory herp that answers after a few milliseconds, like the real api over HTTP. */
class SlowHerpClient extends InMemoryHerpClient {
    private async _later(): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    override async list(...args: Parameters<InMemoryHerpClient["list"]>): ReturnType<InMemoryHerpClient["list"]> {
        await this._later();
        return super.list(...args);
    }
    override async create(...args: Parameters<InMemoryHerpClient["create"]>): ReturnType<InMemoryHerpClient["create"]> {
        await this._later();
        return super.create(...args);
    }
    override async update(...args: Parameters<InMemoryHerpClient["update"]>): ReturnType<InMemoryHerpClient["update"]> {
        await this._later();
        return super.update(...args);
    }
}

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

    it("creates one record when a new row reports several changes at once", async () => {
        const adapter = new InMemoryAdapter();
        const herp = new SlowHerpClient();
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        // A new AvERP record: created, then saved and printed — three trigger rows in one poll.
        adapter.seed("THINGS", [{ ID: 7, NAME: "printed", QTY: 1 }]);
        adapter.emit("THINGS", "7");
        adapter.emit("THINGS", "7");
        adapter.emit("THINGS", "7");
        await table.drainPendingChanges();

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values.name).toBe("printed");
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

    it("propagates a failed exists-query instead of treating it as row absent", async () => {
        // A broken connection during the exists-check must surface as an
        // error — the old behaviour reported "row absent" and attempted a
        // wrong INSERT.
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 42, NAME: "Old" }]);
        adapter.exists = async () => {
            throw new Error("connection lost");
        };
        const insertSpy = jest.spyOn(adapter, "insert");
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

        await expect(table.syncItemToTable({ externalId: 42, name: "New" })).rejects.toThrow(
            "connection lost",
        );
        expect(insertSpy).not.toHaveBeenCalled();
        expect(adapter.rows("THINGS")[0].NAME).toBe("Old");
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

describe("AdapterTable chained transformers", () => {
    it("chains addStrings mappings into one herp field (phone assembly)", async () => {
        // Regression: the engine used to pass the WHOLE output object as
        // valueBefore, so chained addStrings produced "[object Object]…".
        const definition: ISyncTable = {
            name: "customers",
            serviceName: "memory",
            table: "CUSTOMERS",
            entity: "masterdata__customers",
            sync: {
                toHerp: {
                    sources: {
                        main: {
                            all: "SELECT * FROM CUSTOMERS",
                            count: "SELECT COUNT(*) FROM CUSTOMERS",
                            id: "SELECT * FROM CUSTOMERS WHERE id = %id%",
                        },
                    },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "phone",
                            column: "PHONE_PREFIX",
                            transform: [{ type: "addStrings", direction: "toHerp", suffix: "/" }],
                        },
                        {
                            herp: "phone",
                            column: "PHONE_LOCAL",
                            transform: [{ type: "addStrings", direction: "toHerp" }],
                        },
                        {
                            herp: "phone",
                            column: "PHONE_EXTENSION",
                            transform: [{ type: "addStrings", direction: "toHerp", prefix: " - " }],
                        },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        await hashTable.init();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const mapped = await table.mapRowToHerp({
            ID: 1,
            PHONE_PREFIX: "0521",
            PHONE_LOCAL: "12345",
            PHONE_EXTENSION: "9",
        });
        expect(mapped?.phone).toBe("0521/12345 - 9");

        // Missing middle column: the chain must still produce a clean string.
        const partial = await table.mapRowToHerp({ ID: 2, PHONE_PREFIX: "0521" });
        expect(partial?.phone).toBe("0521/");
        await hashTable.close();
    });

    it("an explicit null from a transform clears the field, undefined leaves it alone", async () => {
        // A stale value in the stored herp document (or an earlier chained entry) can only be
        // overridden by sending null; a transform that merely returns undefined must not.
        const definition: ISyncTable = {
            name: "customers",
            serviceName: "memory",
            table: "CUSTOMERS",
            entity: "masterdata__customers",
            sync: {
                toHerp: {
                    sources: {
                        main: {
                            all: "SELECT * FROM CUSTOMERS",
                            count: "SELECT COUNT(*) FROM CUSTOMERS",
                            id: "SELECT * FROM CUSTOMERS WHERE id = %id%",
                        },
                    },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "phone",
                            column: "PHONE_PREFIX",
                            transform: [{ type: "addStrings", direction: "toHerp", suffix: "/" }],
                        },
                        {
                            herp: "phone",
                            column: "PHONE_LOCAL",
                            transform: [
                                { type: "addStrings", direction: "toHerp" },
                                { type: "customFunction", direction: "toHerp", toHerp: { valueFnc: "phoneOrClear" } },
                            ],
                        },
                        {
                            herp: "website",
                            column: "WEBSITE",
                            transform: [{ type: "customFunction", direction: "toHerp", toHerp: { valueFnc: "leaveAlone" } }],
                        },
                        {
                            herp: "name",
                            column: "NAME",
                            mandatory: true,
                            transform: [{ type: "customFunction", direction: "toHerp", toHerp: { valueFnc: "clearAlways" } }],
                        },
                    ],
                },
            },
        };
        const valueFns = ValueFunctions.fromObject({
            phoneOrClear: (value: unknown) => (typeof value === "string" && value.replace(/\D/g, "").length >= 6 ? value : null),
            leaveAlone: () => undefined,
            clearAlways: () => null,
        });
        const adapter = new InMemoryAdapter();
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        await hashTable.init();
        const table = new AdapterTable(definition, adapter, herp, hashTable, valueFns);
        await table.init();

        // a mandatory field cleared to null counts as missing
        await expect(table.mapRowToHerp({ ID: 1, PHONE_PREFIX: "0521", PHONE_LOCAL: "12345", NAME: "x" })).rejects.toThrow(/name/);

        const relaxed: ISyncTable = JSON.parse(JSON.stringify(definition));
        relaxed.sync.toHerp!.mapping = relaxed.sync.toHerp!.mapping.filter((m) => m.herp !== "name");
        const table2 = new AdapterTable(relaxed, adapter, herp, hashTable, valueFns);
        await table2.init();
        const kept = await table2.mapRowToHerp({ ID: 1, PHONE_PREFIX: "0521", PHONE_LOCAL: "12345", WEBSITE: "www.x.de" });
        expect(kept?.phone).toBe("0521/12345");
        expect("website" in (kept ?? {})).toBe(false);
        // an area code alone: the chained value is cleared, not left as "0521/"
        const cleared = await table2.mapRowToHerp({ ID: 2, PHONE_PREFIX: "0521" });
        expect(cleared).toHaveProperty("phone", null);
        await hashTable.close();
    });
});

describe("AdapterTable conflict policies", () => {
    const bidiDefinition: ISyncTable = {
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
                    { herp: "name", column: "NAME" },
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

    /** First sync establishes a baseline, then BOTH sides drift independently. */
    async function driftedSetup(onConflict: "skip" | "preferHerp" | "preferSource") {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "v1" }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(
            bidiDefinition,
            adapter,
            herp,
            hashTable,
            ValueFunctions.fromObject({}),
            { onConflict },
        );
        await table.init();
        await table.syncAllToHerpStart();

        adapter.rows("THINGS")[0].NAME = "table-v2";
        const doc = herp.all("masterdata", "things")[0];
        await herp.update(doc._hid, { name: "herp-v2" });
        return { adapter, herp, table };
    }

    it("skip: records the conflict and touches neither side", async () => {
        const { adapter, herp, table } = await driftedSetup("skip");
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const status = await table.syncAllToHerpStart();
        warn.mockRestore();

        expect(status.conflicts).toBe(1);
        expect(herp.all("masterdata", "things")[0].values.name).toBe("herp-v2");
        expect(adapter.rows("THINGS")[0].NAME).toBe("table-v2");
    });

    it("preferSource: the source row overwrites herp and re-baselines", async () => {
        const { adapter, herp, table } = await driftedSetup("preferSource");
        const status = await table.syncAllToHerpStart();

        expect(status.conflicts).toBe(1);
        expect(herp.all("masterdata", "things")[0].values.name).toBe("table-v2");
        expect(adapter.rows("THINGS")[0].NAME).toBe("table-v2");

        // Re-baselined: the next run is conflict-free and write-free.
        const updateSpy = jest.spyOn(herp, "update");
        const after = await table.syncAllToHerpStart();
        expect(after.conflicts).toBe(0);
        expect(updateSpy).not.toHaveBeenCalled();
    });

    it("preferHerp: the herp state is pushed into the table and re-baselines", async () => {
        const { adapter, herp, table } = await driftedSetup("preferHerp");
        const status = await table.syncAllToHerpStart();

        expect(status.conflicts).toBe(1);
        expect(adapter.rows("THINGS")[0].NAME).toBe("herp-v2");
        expect(herp.all("masterdata", "things")[0].values.name).toBe("herp-v2");

        // Re-baselined: the next run is conflict-free and write-free.
        const updateSpy = jest.spyOn(adapter, "update");
        const after = await table.syncAllToHerpStart();
        expect(after.conflicts).toBe(0);
        expect(updateSpy).not.toHaveBeenCalled();
    });

    it("skip also guards the herp→table direction", async () => {
        const { adapter, table } = await driftedSetup("skip");
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const outcome = await table.syncItemToTable({ externalId: 1, name: "herp-v3" });
        warn.mockRestore();

        // Conflict detected against the drifted source row → no table write.
        expect(outcome).toBe("conflict");
        expect(adapter.rows("THINGS")[0].NAME).toBe("table-v2");
        expect(table.status().conflicts).toBe(1);
    });

    it("a dry run under preferSource only counts the conflict (toHerp bulk)", async () => {
        const { adapter, herp, table } = await driftedSetup("preferSource");
        const dry = await table.syncAllToHerpStart({ dryRun: true });

        expect(dry.conflicts).toBe(1);
        // Neither side written, hashes untouched.
        expect(herp.all("masterdata", "things")[0].values.name).toBe("herp-v2");
        expect(adapter.rows("THINGS")[0].NAME).toBe("table-v2");

        // The real run still sees (and resolves) the conflict.
        const real = await table.syncAllToHerpStart();
        expect(real.conflicts).toBe(1);
        expect(herp.all("masterdata", "things")[0].values.name).toBe("table-v2");
    });

    it("a dry run under preferSource only counts the conflict (herp→table item)", async () => {
        const { adapter, herp, table } = await driftedSetup("preferSource");
        const outcome = await table.syncItemToTable(
            { externalId: 1, name: "herp-v3" },
            { dryRun: true },
        );

        expect(outcome).toBe("conflict");
        expect(table.status().conflicts).toBe(1);
        // A dry run must never write — neither into herp nor into the table.
        expect(herp.all("masterdata", "things")[0].values.name).toBe("herp-v2");
        expect(adapter.rows("THINGS")[0].NAME).toBe("table-v2");
    });
});

describe("AdapterTable child-table aggregation", () => {
    const tierDefinition: ISyncTable = {
        name: "priceTiers",
        serviceName: "memory",
        table: "TIERS",
        entity: "masterdata__products",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: "SELECT * FROM TIERS",
                        count: "SELECT COUNT(*) FROM TIERS",
                        id: "SELECT * FROM TIERS WHERE id = %id%",
                        byGroup: "SELECT * FROM TIERS WHERE ARTICLE_KEY = %value%",
                    },
                },
                keys: { herp: "sku", column: "ARTICLE_KEY", herpField: "fixedPrices" },
                aggregate: {
                    groupBy: "ARTICLE_KEY",
                    sort: "MIN_QTY",
                    item: [
                        { herp: "minQty", column: "MIN_QTY", mandatory: true },
                        { herp: "price", column: "PRICE", mandatory: true },
                    ],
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

    /** byGroup lookup against the in-memory TIERS table (raw key match). */
    function wireByGroup(adapter: InMemoryAdapter): void {
        adapter.lookupImpl = (_query, params) =>
            adapter.rows("TIERS").filter((r) => String(r.ARTICLE_KEY) === String(params.value));
    }

    function seededFixture() {
        const adapter = new InMemoryAdapter();
        // Deliberately unsorted child rows for two parents.
        adapter.seed("TIERS", [
            { ID: 1, ARTICLE_KEY: "A", MIN_QTY: 100, PRICE: 7 },
            { ID: 2, ARTICLE_KEY: "A", MIN_QTY: 1, PRICE: 10 },
            { ID: 3, ARTICLE_KEY: "B", MIN_QTY: 1, PRICE: 4 },
            { ID: 4, ARTICLE_KEY: "A", MIN_QTY: 10, PRICE: 9 },
        ]);
        wireByGroup(adapter);
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "products", values: { sku: "A", title: "Product A" } },
            { bundle: "masterdata", entity: "products", values: { sku: "B", title: "Product B" } },
        ]);
        return { adapter, herp };
    }

    it("groups child rows into one sorted array per parent (one update each)", async () => {
        const { adapter, herp } = seededFixture();
        const updateSpy = jest.spyOn(herp, "update");
        const table = new AdapterTable(tierDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("done");
        expect(status.updates).toBe(2);
        expect(updateSpy).toHaveBeenCalledTimes(2);

        const productA = herp.all("masterdata", "products").find((d) => d.values.sku === "A");
        expect(productA?.values.fixedPrices).toEqual([
            { minQty: 1, price: 10 },
            { minQty: 10, price: 9 },
            { minQty: 100, price: 7 },
        ]);
        expect(productA?.values.title).toBe("Product A"); // untouched
        const productB = herp.all("masterdata", "products").find((d) => d.values.sku === "B");
        expect(productB?.values.fixedPrices).toEqual([{ minQty: 1, price: 4 }]);
        await table.dispose();
    });

    it("skips unchanged groups on the next run and re-aggregates on a child change", async () => {
        const { adapter, herp } = seededFixture();
        const table = new AdapterTable(tierDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart();

        // Unchanged second run: both groups skip, nothing written.
        const updateSpy = jest.spyOn(herp, "update");
        const second = await table.syncAllToHerpStart();
        expect(second.skips).toBe(2);
        expect(updateSpy).not.toHaveBeenCalled();

        // A single child-row change re-aggregates exactly its parent group.
        adapter.rows("TIERS").find((r) => r.ID === 4)!.PRICE = 8.5;
        adapter.emit("TIERS", "4");
        await table.drainPendingChanges();

        expect(updateSpy).toHaveBeenCalledTimes(1);
        const productA = herp.all("masterdata", "products").find((d) => d.values.sku === "A");
        expect(productA?.values.fixedPrices).toEqual([
            { minQty: 1, price: 10 },
            { minQty: 10, price: 8.5 },
            { minQty: 100, price: 7 },
        ]);
        await table.dispose();
    });

    it("records a parent miss instead of creating documents", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("TIERS", [{ ID: 1, ARTICLE_KEY: "GHOST", MIN_QTY: 1, PRICE: 1 }]);
        wireByGroup(adapter);
        const herp = new InMemoryHerpClient();
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const table = new AdapterTable(tierDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        const status = await table.syncAllToHerpStart();
        warn.mockRestore();

        expect(herp.size("masterdata", "products")).toBe(0);
        expect(status.rowErrors).toBe(1);
        expect(status.rowErrorSamples?.[0]?.reason).toContain("not found");
        await table.dispose();
    });

    it("does not wipe the parent array when every child row fails its mandatory check", async () => {
        const { adapter, herp } = seededFixture();
        const table = new AdapterTable(tierDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();
        await table.syncAllToHerpStart(); // parent A now holds 3 tiers

        // Break every child row of group A: PRICE gone → mandatory miss on all.
        for (const r of adapter.rows("TIERS")) {
            if (r.ARTICLE_KEY === "A") r.PRICE = null;
        }
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const status = await table.syncAllToHerpStart();
        warn.mockRestore();

        // The group is reported as a row error, the parent array survives.
        expect(status.rowErrors).toBe(1);
        const productA = herp.all("masterdata", "products").find((d) => d.values.sku === "A");
        expect(productA?.values.fixedPrices).toEqual([
            { minQty: 1, price: 10 },
            { minQty: 10, price: 9 },
            { minQty: 100, price: 7 },
        ]);
        await table.dispose();
    });

    it("normalises padded group keys before the parent lookup (String().trim() default)", async () => {
        const adapter = new InMemoryAdapter();
        // Firebird CHAR-style padding: the raw key never equals the herp sku.
        adapter.seed("TIERS", [{ ID: 1, ARTICLE_KEY: "A   ", MIN_QTY: 1, PRICE: 10 }]);
        wireByGroup(adapter);
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "products", values: { sku: "A", title: "Product A" } },
        ]);
        const table = new AdapterTable(tierDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.rowErrors ?? 0).toBe(0);
        expect(herp.all("masterdata", "products")[0].values.fixedPrices).toEqual([
            { minQty: 1, price: 10 },
        ]);
        await table.dispose();
    });

    it("applies aggregate.keyFnc to the group key before the parent lookup", async () => {
        const definition: ISyncTable = JSON.parse(JSON.stringify(tierDefinition)) as ISyncTable;
        definition.sync.toHerp!.aggregate!.keyFnc = "toSku";

        const adapter = new InMemoryAdapter();
        adapter.seed("TIERS", [{ ID: 1, ARTICLE_KEY: 1001, MIN_QTY: 1, PRICE: 5 }]);
        wireByGroup(adapter);
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "products", values: { sku: "K-1001", title: "Kit" } },
        ]);
        const valueFns = ValueFunctions.fromObject({
            toSku: (value: unknown) => `K-${String(value).trim()}`,
        });
        const table = new AdapterTable(definition, adapter, herp, hashTable, valueFns);
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.rowErrors ?? 0).toBe(0);
        expect(herp.all("masterdata", "products")[0].values.fixedPrices).toEqual([
            { minQty: 1, price: 5 },
        ]);
        await table.dispose();
    });

    it("writes into a nested path, sets aggregate.parentValues and keeps the rest of the parent document", async () => {
        const definition: ISyncTable = JSON.parse(JSON.stringify(tierDefinition)) as ISyncTable;
        definition.sync.toHerp!.keys.herpField = "priceTable.tiers";
        definition.sync.toHerp!.aggregate!.parentValues = { "priceTable.origin": "imported" };

        const adapter = new InMemoryAdapter();
        adapter.seed("TIERS", [{ ID: 1, ARTICLE_KEY: "A", MIN_QTY: 1, PRICE: 5 }]);
        wireByGroup(adapter);
        const herp = new InMemoryHerpClient([
            {
                bundle: "masterdata",
                entity: "products",
                values: { sku: "A", priceTable: { origin: "manual", tiers: [{ minQty: 1, price: 9 }], deviationPercent: -10 } },
            },
        ]);
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        await table.syncAllToHerpStart();
        expect(herp.all("masterdata", "products")[0].values.priceTable).toEqual({
            origin: "imported",
            tiers: [{ minQty: 1, price: 5 }],
            deviationPercent: -10,
        });
        await table.dispose();
    });
});

describe("AdapterTable dry run", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("toHerp: counts would-be creates/updates without touching herp or the hashes", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [
            { ID: 1, NAME: "changed", QTY: 1 },
            { ID: 2, NAME: "new", QTY: 2 },
        ]);
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "things", values: { externalId: 1, name: "old" } },
        ]);
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const dry = await table.syncAllToHerpStart({ dryRun: true });
        expect(dry.creates).toBe(1);
        expect(dry.updates).toBe(1);
        expect(dry.skips).toBe(0);

        // No herp writes …
        expect(herp.size("masterdata", "things")).toBe(1);
        expect(herp.all("masterdata", "things")[0].values.name).toBe("old");

        // … and no hash updates either: a second dry run sees the same picture
        // (recorded hashes would have turned both rows into skips).
        const dryAgain = await table.syncAllToHerpStart({ dryRun: true });
        expect(dryAgain.creates).toBe(1);
        expect(dryAgain.updates).toBe(1);
        expect(dryAgain.skips).toBe(0);

        // The real run then performs exactly the announced writes.
        const real = await table.syncAllToHerpStart();
        expect(real.creates).toBe(1);
        expect(real.updates).toBe(1);
        expect(herp.size("masterdata", "things")).toBe(2);
        expect(
            herp.all("masterdata", "things").find((d) => d.values.externalId === 1)?.values.name,
        ).toBe("changed");

        // And after it, everything is baselined: only skips remain.
        const after = await table.syncAllToHerpStart();
        expect(after.skips).toBe(2);
        expect(after.creates).toBe(0);
        expect(after.updates).toBe(0);
        await table.dispose();
    });

    it("toTable: syncItemToTable dry run leaves the source table untouched", async () => {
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
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 42, NAME: "Old" }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(fromHerpDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        await table.syncItemToTable({ externalId: 42, name: "New" }, { dryRun: true });
        expect(adapter.rows("THINGS")[0].NAME).toBe("Old");
        expect(table.status().updates).toBe(1); // would-be update

        await table.syncItemToTable({ externalId: 7, name: "Zora" }, { dryRun: true });
        expect(adapter.rows("THINGS")).toHaveLength(1);
        expect(table.status().creates).toBe(1); // would-be insert
        await table.dispose();
    });
});

describe("AdapterTable measure integration", () => {
    it("maps a scalar+unit column pair into a herp measure and back (extra unit column)", async () => {
        const definition: ISyncTable = {
            name: "stock",
            serviceName: "memory",
            table: "STOCK",
            entity: "masterdata__stockLevels",
            sync: {
                toHerp: {
                    sources: {
                        main: {
                            all: "SELECT * FROM STOCK",
                            count: "SELECT COUNT(*) FROM STOCK",
                            id: "SELECT * FROM STOCK WHERE id = %id%",
                        },
                    },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "quantity",
                            column: "QTY",
                            mandatory: true,
                            transform: [
                                {
                                    type: "measure",
                                    direction: "both",
                                    unitColumn: "UNIT_KEY",
                                    unitMap: { Stk: "piece", KG: "kilogram" },
                                    toTable: { unitColumn: "UNIT_KEY" },
                                },
                            ],
                        },
                    ],
                },
                fromHerp: {
                    destination: {
                        update: "UPDATE STOCK SET %fields% WHERE id = %id%",
                        insert: "INSERT INTO STOCK (%fields%) VALUES (%fieldValues%)",
                        exists: "SELECT * FROM STOCK WHERE id = %id%",
                    },
                    sources: { main: { entity: "masterdata__stockLevels" } },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "quantity",
                            column: "QTY",
                            transform: [
                                {
                                    type: "measure",
                                    direction: "both",
                                    unitColumn: "UNIT_KEY",
                                    unitMap: { Stk: "piece", KG: "kilogram" },
                                    toTable: { unitColumn: "UNIT_KEY" },
                                },
                            ],
                        },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        const herp = new InMemoryHerpClient();
        const hashTable = buildHashTable();
        await hashTable.init();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        // toHerp: scalar column + external unit key → measure value.
        const mapped = await table.mapRowToHerp({ ID: 1, QTY: "12", UNIT_KEY: "KG" });
        expect(mapped?.quantity).toEqual({ amount: 12, unit: "kilogram" });

        // toTable: measure value → amount column + reverse-mapped unit column.
        const back = await table.mapValuesToTable({
            externalId: 1,
            quantity: { amount: 12, unit: "kilogram", baseAmount: 12000 },
        });
        expect(back?.fieldObject).toEqual({ ID: 1, QTY: 12, UNIT_KEY: "KG" });
        expect(back?.setExpressions).toEqual(["ID=?", "QTY=?", "UNIT_KEY=?"]);
        expect(back?.params).toEqual([1, 12, "KG"]);
        await table.dispose();
        await hashTable.close();
    });
});

describe("AdapterTable raw-vs-populated hashing (conflict baseline)", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("does not read consecutive source changes as conflicts on a resolve-mapped table", async () => {
        // Regression: the conflict check hashed the POPULATED doc from
        // herp.list (references as objects) while the baseline was recorded
        // from the raw merge (references as hid strings) — so after the first
        // write, EVERY later source change looked like a two-sided conflict
        // and was skipped forever.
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
                        {
                            herp: "tax",
                            column: "TAX",
                            transform: [
                                {
                                    type: "resolve",
                                    direction: "toHerp",
                                    toHerp: { entity: "masterdata__taxes", fieldName: "value" },
                                },
                            ],
                        },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, NAME: "v1", TAX: 19 }]);
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "taxes", values: { value: 19 } },
        ]);

        // Simulate the real connector: `list` returns POPULATED documents
        // (reference hids resolved to objects), `listRaw` stays raw.
        const realList = herp.list.bind(herp);
        herp.list = async (bundle: string, entity: string, opts: { filter?: string }) => {
            const res = await realList(bundle, entity, opts);
            return {
                data: res.data.map((d) => ({
                    _hid: d._hid,
                    values: Object.fromEntries(
                        Object.entries(d.values).map(([k, v]) => [
                            k,
                            typeof v === "string" && v.startsWith("Content__")
                                ? { _hid: v, values: { populated: true } }
                                : v,
                        ]),
                    ),
                })),
            };
        };

        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const first = await table.syncAllToHerpStart(); // baseline
        expect(first.creates).toBe(1);

        adapter.rows("THINGS")[0].NAME = "v2";
        const second = await table.syncAllToHerpStart();
        expect(second.conflicts).toBe(0);
        expect(
            herp.all("masterdata", "things").find((d) => d.values.externalId === 1)?.values.name,
        ).toBe("v2");

        adapter.rows("THINGS")[0].NAME = "v3";
        const third = await table.syncAllToHerpStart();
        expect(third.conflicts).toBe(0);
        expect(
            herp.all("masterdata", "things").find((d) => d.values.externalId === 1)?.values.name,
        ).toBe("v3");
        await table.dispose();
    });
});

describe("AdapterTable preferSource in the herp→table direction (byKey)", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    /** Sync key (SKU) deliberately NOT the source PK (ID). */
    const widgetDefinition = (byKey?: string): ISyncTable => ({
        name: "widgets",
        serviceName: "memory",
        table: "WIDGETS",
        entity: "masterdata__widgets",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: "SELECT * FROM WIDGETS",
                        count: "SELECT COUNT(*) FROM WIDGETS",
                        id: "SELECT * FROM WIDGETS WHERE ID = %id%",
                        ...(byKey ? { byKey } : {}),
                    },
                },
                keys: { herp: "sku", column: "SKU" },
                mapping: [
                    { herp: "sku", column: "SKU", mandatory: true },
                    { herp: "name", column: "NAME" },
                ],
            },
            fromHerp: {
                destination: {
                    update: "UPDATE WIDGETS SET %fields% WHERE id = %id%",
                    insert: "INSERT INTO WIDGETS (%fields%) VALUES (%fieldValues%)",
                    exists: "SELECT * FROM WIDGETS WHERE id = %id%",
                },
                sources: { main: { entity: "masterdata__widgets" } },
                keys: { herp: "sku", column: "SKU" },
                mapping: [
                    { herp: "sku", column: "SKU", mandatory: true },
                    { herp: "name", column: "NAME" },
                ],
            },
        },
    });

    async function driftedWidgets(byKey?: string) {
        const adapter = new InMemoryAdapter();
        adapter.seed("WIDGETS", [
            { ID: 1, SKU: 2, NAME: "v1" },
            // PK trap: this row's PK equals the OTHER row's sync key — the
            // `id`-query fallback loads it when asked for sync key "2".
            { ID: 2, SKU: 99, NAME: "unrelated" },
        ]);
        adapter.lookupImpl = (_query, params) =>
            adapter.rows("WIDGETS").filter((r) => String(r.SKU) === String(params.value));
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(
            widgetDefinition(byKey),
            adapter,
            herp,
            hashTable,
            ValueFunctions.fromObject({}),
            { onConflict: "preferSource" },
        );
        await table.init();
        await table.syncAllToHerpStart(); // baseline for both rows

        // Both sides of the SKU=2 pair drift.
        adapter.rows("WIDGETS")[0].NAME = "table-v2";
        const doc = herp.all("masterdata", "widgets").find((d) => d.values.sku === 2)!;
        await herp.update(doc._hid, { name: "herp-v2" });
        return { adapter, herp, table };
    }

    it("without byKey: refuses to resolve via the PK fallback and touches nothing", async () => {
        const { adapter, herp, table } = await driftedWidgets();
        // Uncommitted local change on the unrelated row — the old code would
        // have upserted it into herp (data corruption) and re-baselined.
        adapter.rows("WIDGETS")[1].NAME = "unrelated-v2";

        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const outcome = await table.syncItemToTable({ sku: 2, name: "herp-v2" });
        expect(warn.mock.calls.some((c) => String(c[0]).includes("byKey"))).toBe(true);
        warn.mockRestore();

        expect(outcome).toBe("conflict");
        expect(table.status().conflicts).toBe(1);
        // The unrelated row was NOT pushed into herp …
        expect(
            herp.all("masterdata", "widgets").find((d) => d.values.sku === 99)?.values.name,
        ).toBe("unrelated");
        // … and neither side of the conflicted pair changed.
        expect(
            herp.all("masterdata", "widgets").find((d) => d.values.sku === 2)?.values.name,
        ).toBe("herp-v2");
        expect(adapter.rows("WIDGETS")[0].NAME).toBe("table-v2");
    });

    it("with byKey: the true source row wins and is pushed into herp", async () => {
        const { adapter, herp, table } = await driftedWidgets(
            "SELECT * FROM WIDGETS WHERE SKU = %value%",
        );
        const outcome = await table.syncItemToTable({ sku: 2, name: "herp-v2" });

        expect(outcome).toBe("conflict");
        expect(table.status().conflicts).toBe(1);
        expect(
            herp.all("masterdata", "widgets").find((d) => d.values.sku === 2)?.values.name,
        ).toBe("table-v2");
        expect(adapter.rows("WIDGETS")[0].NAME).toBe("table-v2");
        // The unrelated row stays untouched.
        expect(
            herp.all("masterdata", "widgets").find((d) => d.values.sku === 99)?.values.name,
        ).toBe("unrelated");
    });
});

describe("AdapterTable toTable defaultData & emitColumn collisions", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("does not seed the transform chain with defaultData (merged for unmapped columns only)", async () => {
        const definition: ISyncTable = {
            name: "customers",
            serviceName: "memory",
            table: "CUSTOMERS",
            entity: "masterdata__customers",
            sync: {
                fromHerp: {
                    destination: {
                        update: "UPDATE CUSTOMERS SET %fields% WHERE id = %id%",
                        insert: "INSERT INTO CUSTOMERS (%fields%) VALUES (%fieldValues%)",
                        exists: "SELECT * FROM CUSTOMERS WHERE id = %id%",
                    },
                    sources: { main: { entity: "masterdata__customers" } },
                    keys: { herp: "externalId", column: "ID" },
                    // PHONE also has a default — it must NOT leak into the
                    // addStrings chain; NOTE stays unmapped and keeps it.
                    defaultData: { PHONE: "n/a", NOTE: "imported" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "phonePrefix",
                            column: "PHONE",
                            transform: [{ type: "addStrings", direction: "toTable", suffix: "/" }],
                        },
                        {
                            herp: "phoneLocal",
                            column: "PHONE",
                            transform: [{ type: "addStrings", direction: "toTable" }],
                        },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const mapped = await table.mapValuesToTable({
            externalId: 1,
            phonePrefix: "0521",
            phoneLocal: "12345",
        });
        // Chain result, NOT "n/a0521/12345".
        expect(mapped?.fieldObject.PHONE).toBe("0521/12345");
        // Unmapped column falls back to its default (insert payloads only).
        expect(mapped?.fieldObject.NOTE).toBe("imported");
        // defaultData never enters the UPDATE set.
        expect(mapped?.setExpressions).toEqual(["ID=?", "PHONE=?", "PHONE=?"]);
        await table.dispose();
    });

    it("drops a transformer-emitted column that collides with a mapping entry (mapping wins)", async () => {
        const definition: ISyncTable = {
            name: "stock",
            serviceName: "memory",
            table: "STOCK",
            entity: "masterdata__stockLevels",
            sync: {
                fromHerp: {
                    destination: {
                        update: "UPDATE STOCK SET %fields% WHERE id = %id%",
                        insert: "INSERT INTO STOCK (%fields%) VALUES (%fieldValues%)",
                        exists: "SELECT * FROM STOCK WHERE id = %id%",
                    },
                    sources: { main: { entity: "masterdata__stockLevels" } },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [
                        { herp: "externalId", column: "ID", mandatory: true },
                        {
                            herp: "quantity",
                            column: "QTY",
                            transform: [
                                {
                                    type: "measure",
                                    direction: "toTable",
                                    unitMap: { Stk: "piece", KG: "kilogram" },
                                    // Collides with the explicit UNIT_KEY entry below.
                                    toTable: { unitColumn: "UNIT_KEY" },
                                },
                            ],
                        },
                        { herp: "unitRaw", column: "UNIT_KEY" },
                    ],
                },
            },
        };
        const adapter = new InMemoryAdapter();
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const mapped = await table.mapValuesToTable({
            externalId: 1,
            quantity: { amount: 5, unit: "kilogram" },
            unitRaw: "EXPLICIT",
        });
        expect(warn.mock.calls.some((c) => String(c[0]).includes("collides"))).toBe(true);
        warn.mockRestore();

        // UNIT_KEY appears exactly once and carries the mapping entry's value.
        expect(mapped?.setExpressions).toEqual(["ID=?", "QTY=?", "UNIT_KEY=?"]);
        expect(mapped?.fieldObject.UNIT_KEY).toBe("EXPLICIT");
        expect(mapped?.params).toEqual([1, 5, "EXPLICIT"]);
        await table.dispose();
    });
});

describe("AdapterTable run lifecycle", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = buildHashTable();
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("clears stale row errors and report info at the start of every run", async () => {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [
            { ID: 1, NAME: "a", QTY: 1 },
            { ID: 2, QTY: 2 }, // NAME missing → mandatory row error
        ]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const first = await table.syncAllToHerpStart();
        warn.mockRestore();
        expect(first.rowErrors).toBe(1);
        table.setReportInfo("/tmp/stale-report.csv", 3);

        // Fix the data — the next run must not surface stale errors/report info.
        adapter.rows("THINGS")[1].NAME = "b";
        const second = await table.syncAllToHerpStart();
        expect(second.rowErrors).toBe(0);
        expect(second.rowErrorSamples).toEqual([]);
        expect(second.reportPath).toBeUndefined();
        expect(second.reportRows).toBeUndefined();
        expect(second.status).toBe("done");
        await table.dispose();
    });

    it("captures a failing source count as an error status instead of rejecting", async () => {
        const adapter = new InMemoryAdapter();
        adapter.count = async () => {
            throw new Error("ECONNREFUSED 192.168.0.99:3050");
        };
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(baseDefinition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        await table.init();

        const status = await table.syncAllToHerpStart();
        expect(status.status).toBe("error");
        expect(status.error).toContain("ECONNREFUSED");

        const enqueued = await table.syncAllToHerpEnqueue();
        expect(enqueued.status).toBe("error");
        expect(enqueued.error).toContain("ECONNREFUSED");
        await table.dispose();
    });
});
