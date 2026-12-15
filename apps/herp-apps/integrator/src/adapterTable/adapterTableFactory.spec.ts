import type { IServiceFirebird, ISyncTable } from "../interfaces/interfaces.js";
import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import adapterTableFactory from "./adapterTableFactory.js";
import FirebirdAdapter from "../adapter/FirebirdAdapter.js";
import HashTable from "../sync/HashTable.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of the adapter table factory: the Firebird change trigger of a table is installed
 * only when the source uses the change feed.
 */

interface FakeDb {
    query(q: string, params: unknown[], cb: (err: Error | undefined, result?: unknown) => void): void;
    detach(): void;
}

interface FakePool {
    get(cb: (err: Error | undefined, db: FakeDb) => void): void;
}

const service: IServiceFirebird = {
    name: "AvERP",
    adapter: "firebird",
    host: "localhost",
    port: 3050,
    database: "/nonexistent/test.fdb",
    user: "sysdba",
    password: "masterkey",
};

const definition: ISyncTable = {
    name: "orders",
    serviceName: "AvERP",
    table: "V_BAUF",
    entity: "ordermanagement__order",
    sync: {
        toHerp: {
            sources: { main: { all: "SELECT * FROM V_BAUF", count: "SELECT COUNT(*) FROM V_BAUF", id: "SELECT * FROM V_BAUF WHERE ID = %id%" } },
            keys: { column: "ID", herp: "averpId" },
            mapping: [{ herp: "averpId", column: "ID", mandatory: true }],
        },
    },
};

/** A Firebird adapter on a scripted pool that records every query it is sent. */
function recordingAdapter(changeFeed?: boolean): { adapter: FirebirdAdapter; queries: string[] } {
    const queries: string[] = [];
    const pool: FakePool = {
        get(cb) {
            cb(undefined, {
                query(q, _params, qcb) {
                    queries.push(q);
                    qcb(undefined, []);
                },
                detach() {},
            });
        },
    };
    const adapter = new FirebirdAdapter(changeFeed === undefined ? service : { ...service, changeFeed }, {
        poolFactory: (() => pool) as unknown as () => import("node-firebird").ConnectionPool,
    });
    return { adapter, queries };
}

const triggerQueries = (queries: string[]): string[] => queries.filter((q) => /CREATE TRIGGER V_BAUF_SYNC/.test(q));

describe("adapterTableFactory", () => {
    let hashTable: HashTable;
    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:", logging: false });
        await hashTable.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    const build = async (table: ISyncTable, changeFeed?: boolean): Promise<string[]> => {
        const { adapter, queries } = recordingAdapter(changeFeed);
        adapterTableFactory(table, [adapter], new InMemoryHerpClient(), hashTable, ValueFunctions.fromObject({}));
        // The trigger install runs in the background.
        await new Promise((resolve) => setTimeout(resolve, 10));
        return queries;
    };

    it("installs the change trigger of a table on a source with a change feed", async () => {
        expect(triggerQueries(await build(definition))).toHaveLength(1);
    });

    it("installs no trigger on a source without a change feed", async () => {
        expect(triggerQueries(await build(definition, false))).toHaveLength(0);
    });
});
