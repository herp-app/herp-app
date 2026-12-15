import type { ISyncTable } from "../interfaces/interfaces.js";
import type { IHerpClient } from "../sync/HerpClient.js";
import type { ITableHooksModule } from "./tableHooks.js";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import AdapterTable from "./AdapterTable.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of a bulk run without workflow triggers (`SyncRunOptions.skipWorkflowTriggering`, the
 * night sync): every create and update of the run asks herp to start no workflow, for rows,
 * aggregated groups and the writes of the table hooks alike. A normal run and a single-row sync
 * after it write as always, with workflows.
 */

const QUIET = { skipWorkflowTriggering: true };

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
            aggregate: {
                groupBy: "PARENT",
                item: [{ herp: "qty", column: "QTY", mandatory: true }],
            },
        },
    },
};

describe("AdapterTable runs without workflow triggers", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:" });
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
        jest.restoreAllMocks();
    });

    function build(definition: ISyncTable, table: string, seed: Array<Record<string, unknown>>, hooks?: ITableHooksModule) {
        const adapter = new InMemoryAdapter();
        adapter.seed(table, seed);
        const herp = new InMemoryHerpClient();
        const adapterTable = new AdapterTable(definition, adapter, herp, hashTable, ValueFunctions.fromObject({}), hooks ? { hooks } : {});
        return { adapter, herp, table: adapterTable };
    }

    it("creates and updates the rows of a quiet bulk run with the flag", async () => {
        const { herp, table } = build(rowDefinition, "THINGS", [{ ID: 1, NAME: "renamed" }, { ID: 2, NAME: "new" }]);
        await herp.create("masterdata", "things", { externalId: 1, name: "old" });
        await table.init();
        const create = jest.spyOn(herp, "create");
        const update = jest.spyOn(herp, "update");

        const status = await table.syncAllToHerpStart(QUIET);

        expect(status.status).toBe("done");
        expect(update.mock.calls.map((call) => call[2])).toEqual([QUIET]);
        expect(create.mock.calls.map((call) => call[3])).toEqual([QUIET]);
    });

    it("updates the parents of an aggregated quiet run with the flag", async () => {
        const { herp, table } = build(groupDefinition, "TIERS", [{ ID: 1, PARENT: 1, QTY: 5 }]);
        await herp.create("masterdata", "things", { externalId: 1, tiers: [] });
        await table.init();
        const update = jest.spyOn(herp, "update");

        const status = await table.syncAllToHerpStart(QUIET);

        expect(status.status).toBe("done");
        expect(update.mock.calls.map((call) => call[2])).toEqual([QUIET]);
    });

    it("writes without the flag in a normal run and in a single-row sync after a quiet run", async () => {
        const { adapter, herp, table } = build(rowDefinition, "THINGS", [{ ID: 1, NAME: "first" }]);
        await table.init();
        const create = jest.spyOn(herp, "create");
        const update = jest.spyOn(herp, "update");

        await table.syncAllToHerpStart();
        expect(create.mock.calls.map((call) => call[3])).toEqual([undefined]);

        adapter.seed("THINGS", [{ ID: 1, NAME: "second" }]);
        await table.syncAllToHerpStart(QUIET);
        adapter.seed("THINGS", [{ ID: 1, NAME: "third" }]);
        await table.syncItemToHerp(1);

        expect(update.mock.calls.map((call) => call[2])).toEqual([QUIET, undefined]);
        expect(herp.all("masterdata", "things")[0]?.values.name).toBe("third");
    });

    it("hands the hooks a client that writes with the flag during a quiet run", async () => {
        const hooks: ITableHooksModule = {
            prepareRun: async (ctx) => ctx.herp,
            finishRun: async (state) => {
                const client = state as IHerpClient;
                const [doc] = (await client.listRaw("masterdata", "things", {})).data;
                if (doc) await client.update(doc._hid, { ...doc.values, numbered: true });
            },
        };
        const { herp, table } = build(rowDefinition, "THINGS", [{ ID: 1, NAME: "one" }], hooks);
        await table.init();
        const update = jest.spyOn(herp, "update");

        await table.syncAllToHerpStart(QUIET);

        expect(update.mock.calls.map((call) => call[2])).toEqual([QUIET]);
        expect(herp.all("masterdata", "things")[0]?.values.numbered).toBe(true);
    });
});
