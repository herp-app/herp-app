import Fs from "node:fs/promises";
import Path from "node:path";
import Os from "node:os";
import yaml from "js-yaml";
import { jest, describe, it, expect } from "@jest/globals";
import Sync from "./Sync.js";
import { InMemoryHerpClient } from "./InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

async function withTempConfigDir(
    contents: Record<string, unknown>,
): Promise<{ path: string; cleanup: () => Promise<void> }> {
    const dir = await Fs.mkdtemp(Path.join(Os.tmpdir(), "integrator-test-"));
    // Sync uses Path.dirname(configurationPath); we point at a placeholder file inside `dir`.
    const placeholder = Path.join(dir, "config.json");
    await Fs.writeFile(placeholder, "{}");
    for (const [name, body] of Object.entries(contents)) {
        await Fs.writeFile(Path.join(dir, name), yaml.dump(body));
    }
    return {
        path: placeholder,
        cleanup: async () => Fs.rm(dir, { recursive: true, force: true }),
    };
}

describe("Sync orchestrator", () => {
    it("syncAll runs every yml in syncOrder and reports per-table status", async () => {
        const csv = `ID,NAME\n1,foo\n2,bar\n`;
        const { path, cleanup } = await withTempConfigDir({
            "people.yml": {
                name: "people",
                serviceName: "csvsrc",
                table: "PEOPLE",
                entity: "masterdata__people",
                syncOrder: 1,
                sync: {
                    toHerp: {
                        sources: {
                            main: {
                                all: "SELECT * FROM PEOPLE",
                                count: "SELECT COUNT(*) FROM PEOPLE",
                                id: "SELECT * FROM PEOPLE WHERE id = %id%",
                            },
                        },
                        keys: { herp: "externalId", column: "ID" },
                        mapping: [
                            { herp: "externalId", column: "ID", mandatory: true },
                            { herp: "name", column: "NAME", mandatory: true },
                        ],
                    },
                },
            },
        });

        // Write the CSV file the adapter will load.
        await Fs.writeFile(Path.join(Path.dirname(path), "PEOPLE.csv"), csv);

        const sync = new Sync(
            {
                services: [
                    {
                        name: "csvsrc",
                        adapter: "csv",
                        location: Path.dirname(path),
                        header: true,
                    },
                ],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );

        await sync.init();

        const results = await sync.syncAll();
        expect(results).toHaveLength(1);
        expect(results[0].status).toBe("done");
        expect(results[0].processedElements).toBe(2);

        await sync.dispose();
        await cleanup();
    });

    it("validates yml configs at boot and reports the offending file", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "broken.yml": {
                name: "broken",
                serviceName: "csvsrc",
                table: "X",
                entity: "noBundle",
                sync: {
                    toHerp: {
                        sources: { main: { all: "x", count: "x", id: "x" } },
                        keys: { herp: "a", column: "B" },
                        mapping: [],
                    },
                },
            },
        });

        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: Path.dirname(path) }],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );

        const errs: string[] = [];
        const err = jest.spyOn(console, "error").mockImplementation((...args) => {
            errs.push(args.join(" "));
        });
        await sync.init();
        expect(errs.some((e) => e.includes("broken.yml") && e.includes("bundle__entity"))).toBe(
            true,
        );
        expect(sync.tables).toHaveLength(0);
        err.mockRestore();

        await sync.dispose();
        await cleanup();
    });

    it("pushFromHerp routes to fromHerp-enabled tables only", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "things.yml": {
                name: "things",
                serviceName: "mem",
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
                            { herp: "name", column: "NAME" },
                        ],
                    },
                },
            },
        });

        const sync = new Sync(
            {
                services: [{ name: "mem", adapter: "inMemory" } as any],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();
        const mem = sync.adapter("mem") as any;
        mem.seed("THINGS", []);

        await sync.pushFromHerp("masterdata__things", { externalId: 7, name: "Zora" });

        expect(mem.rows("THINGS")).toEqual([{ ID: 7, NAME: "Zora" }]);
        await sync.dispose();
        await cleanup();
    });

    it("isRunning toggles around syncAll and a second call dedupes", async () => {
        const csv = `ID,NAME\n1,foo\n2,bar\n`;
        const { path, cleanup } = await withTempConfigDir({
            "people.yml": {
                name: "people",
                serviceName: "csvsrc",
                table: "PEOPLE",
                entity: "masterdata__people",
                sync: {
                    toHerp: {
                        sources: {
                            main: {
                                all: "SELECT * FROM PEOPLE",
                                count: "SELECT COUNT(*) FROM PEOPLE",
                                id: "SELECT * FROM PEOPLE WHERE id = %id%",
                            },
                        },
                        keys: { herp: "externalId", column: "ID" },
                        mapping: [
                            { herp: "externalId", column: "ID", mandatory: true },
                            { herp: "name", column: "NAME", mandatory: true },
                        ],
                    },
                },
            },
        });
        await Fs.writeFile(Path.join(Path.dirname(path), "PEOPLE.csv"), csv);

        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: Path.dirname(path) }],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        expect(sync.isRunning).toBe(false);
        const first = sync.syncAll();
        expect(sync.isRunning).toBe(true);
        // Second call while running must reuse the same promise.
        const second = sync.syncAll();
        expect(second).toBe(first);

        await first;
        expect(sync.isRunning).toBe(false);

        // After completion, every table reports "done".
        const status = await sync.status();
        expect(status.every((s) => s.status === "done")).toBe(true);

        await sync.dispose();
        await cleanup();
    });

    it("overallPercentage averages over toHerp tables (75% of 1/5 → 15%)", async () => {
        // We don't actually need to run a real sync to verify the math: build
        // 5 fake yml definitions, init the orchestrator, then poke the
        // internal table state to simulate "first table 75% done, rest idle".
        const yml = (n: number) => ({
            name: `t${n}`,
            serviceName: "mem",
            table: `T${n}`,
            entity: "masterdata__things",
            sync: {
                toHerp: {
                    sources: {
                        main: {
                            all: `SELECT * FROM T${n}`,
                            count: `SELECT COUNT(*) FROM T${n}`,
                            id: `SELECT * FROM T${n} WHERE id = %id%`,
                        },
                    },
                    keys: { herp: "externalId", column: "ID" },
                    mapping: [{ herp: "externalId", column: "ID", mandatory: true }],
                },
            },
        });
        const { path, cleanup } = await withTempConfigDir({
            "t1.yml": yml(1),
            "t2.yml": yml(2),
            "t3.yml": yml(3),
            "t4.yml": yml(4),
            "t5.yml": yml(5),
        });

        const sync = new Sync(
            {
                services: [{ name: "mem", adapter: "inMemory" } as any],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        // Move the first table into a "busy at 75%" state and the others
        // into "idle at 0%" — exactly the snapshot the bug report described.
        const tables = sync.tables;
        expect(tables).toHaveLength(5);
        tables[0].resetForBulkSync();
        (tables[0] as any)._status.status = "busy";
        (tables[0] as any)._status.donePercentage = 75;
        for (let i = 1; i < tables.length; i++) tables[i].resetForBulkSync();

        expect(sync.overallPercentage()).toBe(15);

        await sync.dispose();
        await cleanup();
    });

    it("overallPercentage ignores fromHerp-only tables", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "toh.yml": {
                name: "toh",
                serviceName: "mem",
                table: "TOH",
                entity: "masterdata__things",
                sync: {
                    toHerp: {
                        sources: {
                            main: {
                                all: "SELECT * FROM TOH",
                                count: "SELECT COUNT(*) FROM TOH",
                                id: "SELECT * FROM TOH WHERE id = %id%",
                            },
                        },
                        keys: { herp: "externalId", column: "ID" },
                        mapping: [{ herp: "externalId", column: "ID", mandatory: true }],
                    },
                },
            },
            "froh.yml": {
                name: "froh",
                serviceName: "mem",
                table: "FROH",
                entity: "masterdata__things",
                sync: {
                    fromHerp: {
                        destination: {
                            update: "UPDATE FROH SET %fields% WHERE id = %id%",
                            insert: "INSERT INTO FROH (%fields%) VALUES (%fieldValues%)",
                            exists: "SELECT * FROM FROH WHERE id = %id%",
                        },
                        sources: { main: { entity: "masterdata__things" } },
                        keys: { herp: "externalId", column: "ID" },
                        mapping: [{ herp: "externalId", column: "ID", mandatory: true }],
                    },
                },
            },
        });

        const sync = new Sync(
            {
                services: [{ name: "mem", adapter: "inMemory" } as any],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        const tables = sync.tables;
        const tohTable = tables.find((t) => t.name === "toh")!;
        tohTable.resetForBulkSync();
        (tohTable as any)._status.status = "busy";
        (tohTable as any)._status.donePercentage = 50;

        // With weighted-by-rowcount, the fromHerp-only table (0 rows) would be
        // skipped silently; with simple averaging it would push the result to
        // ~75. The right answer is 50 — only the toHerp table participates.
        expect(sync.overallPercentage()).toBe(50);

        await sync.dispose();
        await cleanup();
    });

    it("status of a fromHerp-only table stays in a terminal state after syncAll", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "things.yml": {
                name: "things",
                serviceName: "mem",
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
                        mapping: [{ herp: "externalId", column: "ID", mandatory: true }],
                    },
                },
            },
        });

        const sync = new Sync(
            {
                services: [{ name: "mem", adapter: "inMemory" } as any],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        // Right after init (no sync has run), the table must already look
        // "done" — otherwise the herp UI sees it as "still running".
        const initial = await sync.status();
        expect(initial[0].status).toBe("done");

        // Running syncAll on a fromHerp-only table must not leave it in a
        // non-terminal state either.
        await sync.syncAll();
        const after = await sync.status();
        expect(after[0].status).toBe("done");

        await sync.dispose();
        await cleanup();
    });

    it("can use a local CSV file as a herp→source export target", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "people.yml": {
                name: "people",
                serviceName: "csvsrc",
                table: "PEOPLE",
                entity: "masterdata__people",
                sync: {
                    fromHerp: {
                        destination: {
                            update: "UPDATE PEOPLE SET %fields% WHERE id = %id%",
                            insert: "INSERT INTO PEOPLE (%fields%) VALUES (%fieldValues%)",
                            exists: "SELECT * FROM PEOPLE WHERE id = %id%",
                        },
                        sources: { main: { entity: "masterdata__people" } },
                        keys: { herp: "externalId", column: "ID" },
                        mapping: [
                            { herp: "externalId", column: "ID", mandatory: true },
                            { herp: "name", column: "NAME" },
                        ],
                    },
                },
            },
        });
        const dir = Path.dirname(path);
        // Seed an existing CSV with one row to test both insert + update paths.
        await Fs.writeFile(Path.join(dir, "PEOPLE.csv"), "ID,NAME\n1,Anna\n");

        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: dir }],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        // Update Anna and add Bob.
        await sync.pushFromHerp("masterdata__people", { externalId: 1, name: "Annabelle" });
        await sync.pushFromHerp("masterdata__people", { externalId: 2, name: "Bob" });

        const csv = await Fs.readFile(Path.join(dir, "PEOPLE.csv"), "utf8");
        expect(csv).toBe("ID,NAME\n1,Annabelle\n2,Bob\n");

        await sync.dispose();
        await cleanup();
    });

    it("rejects fromHerp against a remote CSV at construction time", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "things.yml": {
                name: "things",
                serviceName: "csvsrc",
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
                        mapping: [{ herp: "externalId", column: "ID", mandatory: true }],
                    },
                },
            },
        });

        const sync = new Sync(
            {
                services: [
                    {
                        name: "csvsrc",
                        adapter: "csv",
                        location: "https://example.com/data/",
                    },
                ],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );

        const errs: string[] = [];
        const err = jest.spyOn(console, "error").mockImplementation((...args) => {
            errs.push(args.join(" "));
        });
        await sync.init();
        expect(errs.some((e) => /read-only/.test(e))).toBe(true);
        expect(sync.tables).toHaveLength(0);
        err.mockRestore();
        await sync.dispose();
        await cleanup();
    });
});
