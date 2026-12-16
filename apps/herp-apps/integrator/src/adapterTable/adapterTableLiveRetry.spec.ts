import type { ISyncTable } from "../interfaces/interfaces.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of `sync.toHerp.retryLive`: a change event whose row misses a mandatory field (an order
 * position whose new order has not arrived yet) is synced again after each of the given delays, until
 * it succeeds or the delays run out. Other errors, and tables without the option, are not retried.
 */

function definition(retryLive?: number[]): ISyncTable {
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
                ...(retryLive ? { retryLive } : {}),
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: "parent", column: "PARENT", mandatory: true },
                ],
            },
        },
    };
}

describe("AdapterTable sync.toHerp.retryLive", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:" });
        await hashTable.init();
        jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(async () => {
        await hashTable.close();
        jest.restoreAllMocks();
    });

    function build(retryLive?: number[]) {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", [{ ID: 1, PARENT: null }]);
        const herp = new InMemoryHerpClient();
        const table = new AdapterTable(definition(retryLive), adapter, herp, hashTable, ValueFunctions.fromObject({}));
        return { adapter, herp, table };
    }

    it("syncs a row again after the delay, so it lands once its mandatory field is there", async () => {
        const { adapter, herp, table } = build([0.03]);
        await table.init();

        adapter.emit("THINGS", "1");
        // The linked record arrives while the change waits for its next try.
        await new Promise((resolve) => setTimeout(resolve, 5));
        adapter.seed("THINGS", [{ ID: 1, PARENT: "p1" }]);
        await table.drainPendingChanges();

        expect(herp.all("masterdata", "things").map((doc) => doc.values.parent)).toEqual(["p1"]);
    });

    it("tries once per delay and then gives up with an error", async () => {
        const { adapter, herp, table } = build([0.01, 0.01]);
        const getById = jest.spyOn(adapter, "getById");
        await table.init();

        adapter.emit("THINGS", "1");
        await table.drainPendingChanges();

        expect(getById).toHaveBeenCalledTimes(3);
        expect(herp.all("masterdata", "things")).toHaveLength(0);
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it("does not try again without the option", async () => {
        const { adapter, table } = build();
        const getById = jest.spyOn(adapter, "getById");
        await table.init();

        adapter.emit("THINGS", "1");
        await table.drainPendingChanges();

        expect(getById).toHaveBeenCalledTimes(1);
    });

    it("does not try again when herp rejects the write", async () => {
        const { adapter, herp, table } = build([0.01]);
        adapter.seed("THINGS", [{ ID: 1, PARENT: "p1" }]);
        jest.spyOn(herp, "create").mockRejectedValue(new Error("rejected"));
        const getById = jest.spyOn(adapter, "getById");
        await table.init();

        adapter.emit("THINGS", "1");
        await table.drainPendingChanges();

        expect(getById).toHaveBeenCalledTimes(1);
    });

    it("drops the waiting tries when the table is disposed", async () => {
        const { adapter, table } = build([0.02]);
        const getById = jest.spyOn(adapter, "getById");
        await table.init();

        adapter.emit("THINGS", "1");
        await new Promise((resolve) => setTimeout(resolve, 5));
        await table.dispose();
        await table.drainPendingChanges();
        await new Promise((resolve) => setTimeout(resolve, 40));

        expect(getById).toHaveBeenCalledTimes(1);
    });
});
