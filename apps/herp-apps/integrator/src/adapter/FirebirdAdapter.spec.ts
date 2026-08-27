import type { IServiceFirebird } from "../interfaces/interfaces.js";
import { jest, describe, it, expect } from "@jest/globals";
import FirebirdAdapter from "./FirebirdAdapter.js";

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
    const adapter = new FirebirdAdapter(config);
    // Swap the real connection pool for a scripted one — no DB needed.
    (adapter as unknown as { _pool: FakePool })._pool = pool;
    return adapter;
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
