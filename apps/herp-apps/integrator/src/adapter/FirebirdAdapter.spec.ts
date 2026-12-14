import type { IServiceFirebird } from "../interfaces/interfaces.js";
import { jest, describe, it, expect } from "@jest/globals";
import { EventEmitter } from "node:events";
import FirebirdAdapter from "./FirebirdAdapter.js";

/**
 * @file Specs of the Firebird adapter against a scripted pool: info, BLOB reading, lost connections
 * and the change feed poll.
 */

const config: IServiceFirebird = {
    name: "fb",
    adapter: "firebird",
    host: "localhost",
    port: 3050,
    database: "/nonexistent/test.fdb",
    user: "sysdba",
    password: "masterkey",
};

interface FakeDb {
    query(q: string, params: unknown[], cb: (err: Error | undefined, result?: unknown) => void): void;
    detach(): void;
}

interface FakePool {
    get(cb: (err: Error | undefined, db: FakeDb) => void): void;
}

function buildAdapter(pool: FakePool): FirebirdAdapter {
    // A scripted pool instead of a DB; a rebuilt pool (after a lost connection) is the same
    // script again, so a failure that keeps failing propagates as it would from Firebird.
    return new FirebirdAdapter(config, {
        retryDelayMs: 1,
        poolFactory: (() => pool) as unknown as () => import("node-firebird").ConnectionPool,
    });
}

function failingPool(message: string): FakePool {
    return {
        get(cb) {
            cb(undefined, {
                query(_q, _params, qcb) {
                    qcb(new Error(message));
                },
                detach() {},
            });
        },
    };
}

describe("FirebirdAdapter info", () => {
    it("reports the database file and creation time from MON$DATABASE", async () => {
        const created = new Date(2026, 8, 22, 6, 49, 35); // what the driver builds from the raw (zone-less) fields
        const pool: FakePool = {
            get(cb) {
                cb(undefined, {
                    query(q, _params, qcb) {
                        qcb(undefined, /MON\$DATABASE/.test(q) ? [{ DB_FILE: "C:\\AVERP\\DEMO.GDB", CREATED_AT: created }] : []);
                    },
                    detach() {},
                });
            },
        };
        const info = await buildAdapter(pool).info();
        expect(info).toEqual({ database: expect.any(String), file: "C:\\AVERP\\DEMO.GDB", createdAt: "2026-09-22 06:49:35" });
    });
});

describe("FirebirdAdapter query errors", () => {
    it("propagates query errors instead of resolving undefined", async () => {
        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        const adapter = buildAdapter(failingPool("boom"));
        await expect(adapter.count("SELECT COUNT(*) FROM X")).rejects.toThrow("boom");
        err.mockRestore();
    });

    it("rejects a failed exists-query — never reports 'row absent'", async () => {
        // The old behaviour returned undefined on error, which the engine
        // read as "row does not exist" and answered with a wrong INSERT.
        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        const adapter = buildAdapter(failingPool("connection lost"));
        await expect(
            adapter.exists("SELECT * FROM X WHERE id = %id%", 1),
        ).rejects.toThrow("connection lost");
        err.mockRestore();
    });

    it("still resolves rows on success", async () => {
        const adapter = buildAdapter({
            get(cb) {
                cb(undefined, {
                    query(_q, _params, qcb) {
                        qcb(undefined, [{ COUNT: 7 }]);
                    },
                    detach() {},
                });
            },
        });
        await expect(adapter.count("SELECT COUNT(*) FROM X")).resolves.toBe(7);
    });
});

describe("FirebirdAdapter BLOB materialization", () => {
    /**
     * node-firebird delivers BLOB cells as reader FUNCTIONS
     * (`fn(cb(err, name, emitter))`, the emitter streaming Buffer chunks).
     * The adapter must resolve them to UTF-8 strings before returning rows.
     */
    function fakeBlobReader(chunks: Array<Buffer | string>) {
        return (cb: (err: Error | undefined, name: string, emitter: NodeJS.EventEmitter) => void) => {
            const emitter = new EventEmitter();
            cb(undefined, "TEXT", emitter);
            setImmediate(() => {
                for (const chunk of chunks) emitter.emit("data", chunk);
                emitter.emit("end");
            });
        };
    }

    it("resolves blob functions to UTF-8 strings (trailing NULs stripped)", async () => {
        const adapter = buildAdapter({
            get(cb) {
                cb(undefined, {
                    query(_q, _params, qcb) {
                        qcb(undefined, [
                            {
                                ID: 1,
                                TEXT: fakeBlobReader([
                                    Buffer.from("Kleberü", "utf8"),
                                    Buffer.from("cken", "utf8"),
                                ]),
                            },
                            { ID: 2, TEXT: null },
                        ]);
                    },
                    detach() {},
                });
            },
        });
        const rows = await adapter.pageAll("SELECT ID, TEXT FROM BARTIN", 0, 10);
        expect(rows).toEqual([
            { ID: 1, TEXT: "Kleberücken" },
            { ID: 2, TEXT: null },
        ]);
    });

    it("drains blobs before detaching the connection", async () => {
        let detached = false;
        let detachedBeforeBlobRead: boolean | undefined;
        const adapter = buildAdapter({
            get(cb) {
                cb(undefined, {
                    query(_q, _params, qcb) {
                        const reader = (
                            rcb: (err: Error | undefined, name: string, emitter: NodeJS.EventEmitter) => void,
                        ) => {
                            detachedBeforeBlobRead = detached;
                            const emitter = new EventEmitter();
                            rcb(undefined, "TEXT", emitter);
                            setImmediate(() => {
                                emitter.emit("data", Buffer.from("x"));
                                emitter.emit("end");
                            });
                        };
                        qcb(undefined, [{ ID: 1, TEXT: reader }]);
                    },
                    detach() {
                        detached = true;
                    },
                });
            },
        });
        const rows = await adapter.pageAll("SELECT ID, TEXT FROM BARTIN", 0, 10);
        expect(rows[0].TEXT).toBe("x");
        expect(detachedBeforeBlobRead).toBe(false);
        expect(detached).toBe(true);
    });

    it("propagates blob read errors", async () => {
        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        const adapter = buildAdapter({
            get(cb) {
                cb(undefined, {
                    query(_q, _params, qcb) {
                        const reader = (
                            rcb: (err: Error | undefined, name: string, emitter: NodeJS.EventEmitter) => void,
                        ) => {
                            rcb(new Error("blob gone"), "TEXT", new EventEmitter());
                        };
                        qcb(undefined, [{ ID: 1, TEXT: reader }]);
                    },
                    detach() {},
                });
            },
        });
        await expect(adapter.pageAll("SELECT ID, TEXT FROM BARTIN", 0, 10)).rejects.toThrow("blob gone");
        err.mockRestore();
    });
});

describe("FirebirdAdapter lost connections", () => {
    const workingPool = (rows: unknown): FakePool => ({
        get(cb) {
            cb(undefined, {
                query(_q, _params, qcb) {
                    qcb(undefined, rows);
                },
                detach() {},
            });
        },
    });

    function buildReconnecting(first: FakePool, rebuilt: FakePool, queryTimeoutMs: number): { adapter: FirebirdAdapter; rebuilds: () => number } {
        let rebuilds = -1; // the constructor builds the first pool
        const factory = (): FakePool => {
            rebuilds += 1;
            return rebuilds === 0 ? first : rebuilt;
        };
        const adapter = new FirebirdAdapter(config, {
            queryTimeoutMs,
            retryDelayMs: 1,
            poolFactory: factory as unknown as () => import("node-firebird").ConnectionPool,
        });
        return { adapter, rebuilds: () => rebuilds };
    }

    it("a query that never answers times out, the pool is rebuilt and the query retried", async () => {
        const hung: FakePool = { get() { /* the peer went away while the machine slept */ } };
        const { adapter, rebuilds } = buildReconnecting(hung, workingPool([{ COUNT: 7 }]), 30);
        await expect(adapter.count("SELECT COUNT(*) FROM X")).resolves.toBe(7);
        expect(rebuilds()).toBe(1);
    });

    it("a socket error rebuilds the pool and retries, a plain SQL error does not", async () => {
        const reset = failingPool("read ECONNRESET");
        const { adapter, rebuilds } = buildReconnecting(reset, workingPool([{ COUNT: 3 }]), 500);
        await expect(adapter.count("SELECT COUNT(*) FROM X")).resolves.toBe(3);
        expect(rebuilds()).toBe(1);

        const sql = buildReconnecting(failingPool("Dynamic SQL Error, Table unknown"), workingPool([]), 500);
        await expect(sql.adapter.count("SELECT COUNT(*) FROM NOPE")).rejects.toThrow(/Table unknown/);
        expect(sql.rebuilds()).toBe(0);
    });
});

describe("FirebirdAdapter change feed", () => {
    it("claims every HERPSYNC row of a poll but hands each source row to its listeners once", async () => {
        const deleted: unknown[] = [];
        const pool: FakePool = {
            get(cb) {
                cb(undefined, {
                    query(q, params, qcb) {
                        if (/FROM HERPSYNC WHERE DONE = 2/.test(q)) {
                            // Created, saved and printed: the invoice three times, a position once.
                            qcb(undefined, [
                                { ID: 41, FTABLE: "BRRC                 ", FID: 20917, DONE: 2 },
                                { ID: 42, FTABLE: "BRRCP", FID: 138731, DONE: 2 },
                                { ID: 43, FTABLE: "BRRC", FID: 20917, DONE: 2 },
                                { ID: 44, FTABLE: "BRRC", FID: 20917, DONE: 2 },
                            ]);
                            return;
                        }
                        if (/^DELETE FROM HERPSYNC/.test(q)) deleted.push(params[0]);
                        qcb(undefined, []);
                    },
                    detach() {},
                });
            },
        };
        const adapter = buildAdapter(pool);
        const invoices: string[] = [];
        const positions: string[] = [];
        adapter.onChange("BRRC", (ev) => invoices.push(ev.id));
        adapter.onChange("BRRCP", (ev) => positions.push(ev.id));

        await (adapter as unknown as { _tick(): Promise<void> })._tick();

        expect(deleted).toEqual([41, 42, 43, 44]);
        expect(invoices).toEqual(["20917"]);
        expect(positions).toEqual(["138731"]);
    });
});
