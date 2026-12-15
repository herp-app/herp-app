import type { ISyncTable } from "../interfaces/interfaces.js";
import type { HerpValues } from "../sync/HerpClient.js";
import type { IReportEntry } from "../sync/RunReport.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import RunReport from "../sync/RunReport.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of `sync.toHerp.updateOnly`: the table writes onto records another table creates (the
 * status of an order). A row without its record is skipped, with no create, no row error and no hash
 * baseline, so it syncs as soon as the record exists. Bulk runs count and report the skip.
 */

const definition: ISyncTable = {
    name: "thingStatus",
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
            updateOnly: true,
            defaultData: { name: "never used" },
            mapping: [
                { herp: "externalId", column: "ID", mandatory: true },
                { herp: "status", column: "STATUS", mandatory: true },
            ],
        },
    },
};

/** The report entries of one kind that a run added. */
function entriesOf(add: jest.SpiedFunction<RunReport["add"]>, kind: string): Array<Omit<IReportEntry, "timestamp">> {
    return add.mock.calls.map((call) => call[0]).filter((entry) => entry.kind === kind);
}

describe("AdapterTable sync.toHerp.updateOnly", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:" });
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
        jest.restoreAllMocks();
    });

    function build(rows: Array<Record<string, unknown>>, seed: HerpValues[]) {
        const adapter = new InMemoryAdapter();
        adapter.seed("THINGS", rows);
        const herp = new InMemoryHerpClient(seed.map((values) => ({ bundle: "masterdata", entity: "things", values })));
        const table = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}));
        return { adapter, herp, table };
    }

    const statusOf = (herp: InMemoryHerpClient) =>
        herp
            .all("masterdata", "things")
            .map((doc) => `${String(doc.values.externalId)}:${String(doc.values.status)}`)
            .sort();

    it("updates the record another table made, skips the row without one, counts and reports it", async () => {
        const { herp, table } = build(
            [
                { ID: 1, STATUS: "done" },
                { ID: 2, STATUS: "created" },
            ],
            [{ externalId: 1, name: "one", status: "created" }],
        );
        const create = jest.spyOn(herp, "create");
        await table.init();
        const report = new RunReport();
        const add = jest.spyOn(report, "add");

        const status = await table.syncAllToHerpStart({ report });

        expect(status.status).toBe("done");
        expect(create).not.toHaveBeenCalled();
        expect(statusOf(herp)).toEqual(["1:done"]);
        expect(status.updates).toBe(1);
        expect(status.missingSkips).toBe(1);
        expect(status.rowErrors ?? 0).toBe(0);
        expect(entriesOf(add, "recordMissing")).toEqual([
            expect.objectContaining({ table: "thingStatus", direction: "toHerp", rowId: "2", field: "externalId", value: 2 }),
        ]);
    });

    it("syncs the skipped row once its record exists, as the skip left no hash baseline", async () => {
        const { herp, table } = build([{ ID: 2, STATUS: "production" }], []);
        await table.init();
        await table.syncAllToHerpStart();
        expect(statusOf(herp)).toEqual([]);

        await herp.create("masterdata", "things", { externalId: 2, name: "two", status: "created" });
        const status = await table.syncAllToHerpStart();

        expect(status.skips ?? 0).toBe(0);
        expect(status.missingSkips ?? 0).toBe(0);
        expect(statusOf(herp)).toEqual(["2:production"]);
    });

    it("skips a live change of a row without its record, with no create and no row error", async () => {
        const { adapter, herp, table } = build([{ ID: 2, STATUS: "created" }], []);
        await table.init();

        adapter.emit("THINGS", "2");
        await table.drainPendingChanges();

        expect(statusOf(herp)).toEqual([]);
        expect(table.status().rowErrors ?? 0).toBe(0);
    });
});
