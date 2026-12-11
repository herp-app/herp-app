import type { ISyncTable } from "../interfaces/interfaces.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of a table whose writes keep the record's audit fields (`sync.toHerp.keepAuditFields`):
 * side data such as price tiers or texts is no edit of the record, so every update of such a table
 * asks herp to leave `updatedBy` and `updatedAt` as they are, for rows and aggregated groups, in a
 * normal run, a run without workflow triggers and a single-row sync. A create is no update and goes
 * without the flag, and a table without the option writes as always.
 */

const KEEP = { keepAuditFields: true };

function rowDefinition(keepAuditFields?: boolean): ISyncTable {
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
                ...(keepAuditFields === undefined ? {} : { keepAuditFields }),
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: "name", column: "NAME", mandatory: true },
                ],
            },
        },
    };
}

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
            keepAuditFields: true,
            aggregate: {
                groupBy: "PARENT",
                item: [{ herp: "qty", column: "QTY", mandatory: true }],
            },
        },
    },
};

describe("AdapterTable keepAuditFields", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:" });
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
        jest.restoreAllMocks();
    });

    function build(definition: ISyncTable, table: string, seed: Array<Record<string, unknown>>) {
        const adapter = new InMemoryAdapter();
        adapter.seed(table, seed);
        const herp = new InMemoryHerpClient();
        const adapterTable = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}), {});
        return { adapter, herp, table: adapterTable };
    }

    it("updates the rows with the flag and creates new ones without it", async () => {
        const { herp, table } = build(rowDefinition(true), "THINGS", [{ ID: 1, NAME: "renamed" }, { ID: 2, NAME: "new" }]);
        await herp.create("masterdata", "things", { externalId: 1, name: "old" });
        await table.init();
        const create = jest.spyOn(herp, "create");
        const update = jest.spyOn(herp, "update");

        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("done");
        expect(update.mock.calls.map((call) => call[2])).toEqual([KEEP]);
        expect(create.mock.calls.map((call) => call[3])).toEqual([undefined]);
    });

    it("updates the parents of an aggregated table with the flag", async () => {
        const { herp, table } = build(groupDefinition, "TIERS", [{ ID: 1, PARENT: 1, QTY: 5 }]);
        await herp.create("masterdata", "things", { externalId: 1, tiers: [] });
        await table.init();
        const update = jest.spyOn(herp, "update");

        const status = await table.syncAllToHerpStart();

        expect(status.status).toBe("done");
        expect(update.mock.calls.map((call) => call[2])).toEqual([KEEP]);
    });

    it("sends it beside the flag of a run without workflow triggers, and in a single-row sync", async () => {
        const { adapter, herp, table } = build(rowDefinition(true), "THINGS", [{ ID: 1, NAME: "second" }]);
        await herp.create("masterdata", "things", { externalId: 1, name: "first" });
        await table.init();
        const update = jest.spyOn(herp, "update");

        await table.syncAllToHerpStart({ skipWorkflowTriggering: true });
        adapter.seed("THINGS", [{ ID: 1, NAME: "third" }]);
        await table.syncItemToHerp(1);

        expect(update.mock.calls.map((call) => call[2])).toEqual([{ keepAuditFields: true, skipWorkflowTriggering: true }, KEEP]);
        expect(herp.all("masterdata", "things")[0]?.values.name).toBe("third");
    });

    it("writes without the flag when the table does not ask for it", async () => {
        const { herp, table } = build(rowDefinition(), "THINGS", [{ ID: 1, NAME: "renamed" }]);
        await herp.create("masterdata", "things", { externalId: 1, name: "old" });
        await table.init();
        const update = jest.spyOn(herp, "update");

        await table.syncAllToHerpStart();

        expect(update.mock.calls.map((call) => call[2])).toEqual([undefined]);
    });
});
