import Fs from "node:fs/promises";
import Path from "node:path";
import Os from "node:os";
import yaml from "js-yaml";
import { jest, describe, it, expect } from "@jest/globals";
import Sync from "./Sync.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import { InMemoryHerpClient } from "./InMemoryHerpClient.js";
import { ValueFunctions } from "../transformers/valueFnc.js";

/**
 * @file Specs of the sync orchestrator: syncAll runs the tables in syncOrder (with or without
 * workflow triggers in herp), validates the yml configs, routes herp pushes, reports progress and
 * exports to a CSV target.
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

    it("syncAll without workflow triggers hands the option to every table's writes", async () => {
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
        await Fs.writeFile(Path.join(Path.dirname(path), "PEOPLE.csv"), `ID,NAME\n1,foo\n`);
        const herp = new InMemoryHerpClient();
        const create = jest.spyOn(herp, "create");
        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: Path.dirname(path), header: true }],
                hashTable: { dialect: "sqlite", storage: ":memory:" } as any,
            },
            { configurationPath: path, herp, valueFns: ValueFunctions.fromObject({}) },
        );
        await sync.init();

        await sync.syncAll({ skipWorkflowTriggering: true });

        expect(create.mock.calls.map((call) => call[3])).toEqual([{ skipWorkflowTriggering: true }]);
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

    it("pushFromHerp retries, dead-letters the final failure, and requeue succeeds", async () => {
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
                services: [{ name: "mem", adapter: "inMemory" }],
                hashTable: { dialect: "sqlite", storage: ":memory:" },
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
                retry: { attempts: 2, baseDelayMs: 1 },
            },
        );
        await sync.init();

        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("THINGS", []);
        const realExists = mem.exists.bind(mem);
        let attempts = 0;
        let failing = true;
        mem.exists = async (q: string, id: string | number) => {
            attempts++;
            if (failing) throw new Error("db down");
            return realExists(q, id);
        };

        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        await sync.pushFromHerp("masterdata__things", { externalId: 7, name: "Zora" });
        err.mockRestore();

        // Bounded retry: 2 attempts, then dead-lettered — nothing written.
        expect(attempts).toBe(2);
        expect(mem.rows("THINGS")).toEqual([]);
        const letters = await sync.deadLetters();
        expect(letters).toHaveLength(1);
        expect(letters[0]).toEqual(
            expect.objectContaining({
                syncName: "things",
                direction: "toTable",
                key: "7",
                attempts: 2,
                error: expect.stringContaining("db down"),
            }),
        );
        expect(letters[0].payload).toEqual({ externalId: 7, name: "Zora" });
        expect(letters[0].failedAt).toBeTruthy();

        // Source recovers → requeue replays the push and clears the entry.
        failing = false;
        await sync.requeueDeadLetter(letters[0].id);
        expect(mem.rows("THINGS")).toEqual([{ ID: 7, NAME: "Zora" }]);
        expect(await sync.deadLetters()).toHaveLength(0);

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

describe("Sync run reports & dry runs", () => {
    const peopleYml = (extraMapping: unknown[] = []) => ({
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
                    ...extraMapping,
                ],
            },
        },
    });

    it("a run with fallback hits writes configuration/reports/<syncName>-<runId>.csv", async () => {
        const { path, cleanup } = await withTempConfigDir({
            "people.yml": peopleYml([
                {
                    herp: "tax",
                    column: "TAX",
                    transform: [
                        {
                            type: "resolve",
                            direction: "toHerp",
                            toHerp: {
                                entity: "masterdata__taxes",
                                fieldName: "value",
                                fallBackValue: "Content__masterdata__taxes.fb",
                            },
                        },
                    ],
                },
            ]),
        });
        const dir = Path.dirname(path);
        // No masterdata__taxes documents exist → every TAX resolve falls back.
        await Fs.writeFile(Path.join(dir, "PEOPLE.csv"), "ID,NAME,TAX\n1,foo,19\n2,bar,7\n");

        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: dir, header: true }],
                hashTable: { dialect: "sqlite", storage: ":memory:" },
            },
            {
                configurationPath: path,
                herp: new InMemoryHerpClient(),
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        const log = jest.spyOn(console, "log").mockImplementation(() => {});
        const results = await sync.syncAll();
        log.mockRestore();

        // The status mentions the report path and row count …
        expect(results[0].reportRows).toBe(2);
        expect(results[0].reportPath).toMatch(/reports[/\\]people-.*\.csv$/);

        // … and the CSV holds one resolveFallback row per source row.
        const csv = await Fs.readFile(results[0].reportPath!, "utf8");
        const lines = csv.trim().split("\n");
        expect(lines[0]).toBe("timestamp,table,direction,rowId,kind,field,value,message,count");
        // Distinct offending values stay distinct rows (count 1 each);
        // identical events would collapse into one row with a higher count.
        expect(lines).toHaveLength(3);
        expect(lines[1]).toContain("resolveFallback");
        expect(lines[1]).toContain("people,toHerp,1");
        expect(lines[2]).toContain("people,toHerp,2");
        expect(lines[1].endsWith(",1")).toBe(true);

        await sync.dispose();
        await cleanup();
    });

    it("dry run leaves targets and hashes untouched while reporting correct counts", async () => {
        const { path, cleanup } = await withTempConfigDir({ "people.yml": peopleYml() });
        const dir = Path.dirname(path);
        await Fs.writeFile(Path.join(dir, "PEOPLE.csv"), "ID,NAME\n1,foo\n2,bar\n");

        const herp = new InMemoryHerpClient();
        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: dir, header: true }],
                hashTable: { dialect: "sqlite", storage: ":memory:" },
            },
            {
                configurationPath: path,
                herp,
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        const dry = await sync.syncAll({ dryRun: true });
        expect(dry[0].status).toBe("done");
        expect(dry[0].creates).toBe(2);
        expect(dry[0].updates).toBe(0);
        expect(dry[0].skips).toBe(0);
        // No herp writes.
        expect(herp.size("masterdata", "people")).toBe(0);

        // Hashes untouched: the real run still performs both creates …
        const real = await sync.syncAll();
        expect(real[0].creates).toBe(2);
        expect(herp.size("masterdata", "people")).toBe(2);

        // … and only now does everything skip.
        const after = await sync.syncAll();
        expect(after[0].skips).toBe(2);
        expect(after[0].creates).toBe(0);

        await sync.dispose();
        await cleanup();
    });
    it("syncByTable with skipHashShortcut re-evaluates unchanged rows without writing or rehashing", async () => {
        const { path, cleanup } = await withTempConfigDir({ "people.yml": peopleYml() });
        const dir = Path.dirname(path);
        await Fs.writeFile(Path.join(dir, "PEOPLE.csv"), "ID,NAME\n1,foo\n2,bar\n");

        const herp = new InMemoryHerpClient();
        const sync = new Sync(
            {
                services: [{ name: "csvsrc", adapter: "csv", location: dir, header: true }],
                hashTable: { dialect: "sqlite", storage: ":memory:" },
            },
            {
                configurationPath: path,
                herp,
                valueFns: ValueFunctions.fromObject({}),
            },
        );
        await sync.init();

        // Baseline: a real run creates both rows and records their hashes.
        const real = await sync.syncByTable("people");
        expect(real?.creates).toBe(2);
        expect(herp.size("masterdata", "people")).toBe(2);

        // A plain dry run skips both unchanged rows …
        const dry = await sync.syncByTable("people", { dryRun: true });
        expect(dry?.skips).toBe(2);
        expect(dry?.updates).toBe(0);

        // … the probe re-evaluates them as would-be updates, writes nothing …
        const updateSpy = jest.spyOn(herp, "update");
        const probe = await sync.syncByTable("people", {
            dryRun: true,
            skipHashShortcut: true,
            hookParams: { probe: true },
        });
        expect(probe?.status).toBe("done");
        expect(probe?.skips).toBe(0);
        expect(probe?.updates).toBe(2);
        expect(probe?.creates).toBe(0);
        expect(probe?.processedElements).toBe(2);
        expect(probe?.numberOfElements).toBe(2);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(herp.size("masterdata", "people")).toBe(2);

        // … and leaves the baselines alone: the next real run skips everything.
        const after = await sync.syncByTable("people");
        expect(after?.skips).toBe(2);
        expect(after?.updates).toBe(0);

        await sync.dispose();
        await cleanup();
    });
});

describe("Sync run lifecycle & failure surfacing", () => {
    const bidiThingsYml = {
        name: "things",
        serviceName: "mem",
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

    async function buildSync(herp = new InMemoryHerpClient()) {
        const { path, cleanup } = await withTempConfigDir({ "things.yml": bidiThingsYml });
        const sync = new Sync(
            {
                services: [{ name: "mem", adapter: "inMemory" }],
                hashTable: { dialect: "sqlite", storage: ":memory:" },
            },
            {
                configurationPath: path,
                herp,
                valueFns: ValueFunctions.fromObject({}),
                retry: { attempts: 2, baseDelayMs: 1 },
            },
        );
        return { sync, cleanup };
    }

    it("syncByTable returns an errored status instead of throwing when the source is down", async () => {
        const { sync, cleanup } = await buildSync();
        await sync.init();
        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("THINGS", [{ ID: 1, NAME: "a" }]);
        mem.count = async () => {
            throw new Error("ECONNREFUSED source-db");
        };

        const status = await sync.syncByTable("things");
        expect(status?.status).toBe("error");
        expect(status?.error).toContain("ECONNREFUSED");

        // syncAll shows the same error state instead of hiding it at "idle".
        const all = await sync.syncAll();
        expect(all[0].status).toBe("error");
        expect(all[0].error).toContain("ECONNREFUSED");

        await sync.dispose();
        await cleanup();
    });

    it("surfaces a failed adapter install on every table of that service and keeps booting", async () => {
        const installSpy = jest
            .spyOn(InMemoryAdapter.prototype, "install")
            .mockRejectedValue(new Error("no connection to source"));
        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        const herp = new InMemoryHerpClient();
        const { sync, cleanup } = await buildSync(herp);
        await sync.init(); // must not throw
        installSpy.mockRestore();
        err.mockRestore();

        const status = await sync.status();
        expect(status[0].status).toBe("error");
        expect(status[0].error).toContain("install failed");
        expect(status[0].error).toContain("no connection to source");

        // The change feed of the broken adapter is NOT subscribed: a change
        // event must not trigger a sync.
        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("THINGS", [{ ID: 1, NAME: "a" }]);
        mem.emit("THINGS", "1");
        await sync.tables[0].drainPendingChanges();
        expect(herp.size("masterdata", "things")).toBe(0);

        await sync.dispose();
        await cleanup();
    });

    it("requeue keeps the dead letter when the replay does not write (conflict skip)", async () => {
        const herp = new InMemoryHerpClient();
        const { sync, cleanup } = await buildSync(herp);
        await sync.init();
        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("THINGS", [{ ID: 1, NAME: "v1" }]);
        await sync.syncByTable("things"); // toHerp baseline

        // Drift BOTH sides so the replay hits a two-sided conflict.
        mem.rows("THINGS")[0].NAME = "table-v2";
        const doc = herp.all("masterdata", "things")[0];
        await herp.update(doc._hid, { name: "herp-v2" });

        // Park a dead letter: the conflict check's source read fails hard.
        const realGetById = mem.getById.bind(mem);
        mem.getById = async () => {
            throw new Error("db down");
        };
        const err = jest.spyOn(console, "error").mockImplementation(() => {});
        await sync.pushFromHerp("masterdata__things", { externalId: 1, name: "herp-v2" });
        err.mockRestore();
        mem.getById = realGetById;
        const letters = await sync.deadLetters();
        expect(letters).toHaveLength(1);

        // The source is back, but the replay hits the conflict-skip path:
        // nothing is written, so the letter MUST stay parked.
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        await expect(sync.requeueDeadLetter(letters[0].id)).rejects.toThrow(/did not write/);
        warn.mockRestore();
        expect(await sync.deadLetters()).toHaveLength(1);
        expect(mem.rows("THINGS")[0].NAME).toBe("table-v2");

        await sync.dispose();
        await cleanup();
    });
});

describe("Sync aggregate tables that follow their parent (followParent)", () => {
    // A head table and two child tables that collect their rows into the head's record. In the
    // source the children are written BEFORE the head becomes visible to the head's id query (a
    // record released after its positions exist), so only the head's change event says "now".
    const heads = {
        name: "heads",
        serviceName: "mem",
        table: "HEADS",
        entity: "docs__record",
        syncOrder: 1,
        sync: {
            toHerp: {
                sources: { main: { all: "SELECT * FROM HEADS", count: "SELECT COUNT(*) FROM HEADS", id: "SELECT * FROM HEADS WHERE id = %id%" } },
                keys: { herp: "externalId", column: "ID" },
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: "title", column: "TITLE" },
                ],
            },
        },
    };
    function child(name: string, table: string, herpField: string, syncOrder: number, followParent?: string) {
        return {
            name,
            serviceName: "mem",
            table,
            entity: "docs__record",
            syncOrder,
            sync: {
                toHerp: {
                    sources: {
                        main: {
                            all: `SELECT * FROM ${table}`,
                            count: `SELECT COUNT(*) FROM ${table}`,
                            id: `SELECT * FROM ${table} WHERE id = %id%`,
                            byGroup: `SELECT * FROM ${table} WHERE HEAD_ID = %value%`,
                        },
                    },
                    keys: { herp: "externalId", column: "HEAD_ID", herpField },
                    aggregate: { groupBy: "HEAD_ID", sort: "ID", ...(followParent ? { followParent } : {}), item: [{ herp: "text", column: "TEXT" }] },
                },
            },
        };
    }

    async function build(files: Record<string, unknown>, herp = new InMemoryHerpClient()) {
        const { path, cleanup } = await withTempConfigDir(files);
        const sync = new Sync(
            { services: [{ name: "mem", adapter: "inMemory" }], hashTable: { dialect: "sqlite", storage: ":memory:" } },
            { configurationPath: path, herp, valueFns: ValueFunctions.fromObject({}) },
        );
        await sync.init();
        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("LINES", [{ ID: "11", HEAD_ID: "1", TEXT: "second" }, { ID: "10", HEAD_ID: "1", TEXT: "first" }]);
        mem.seed("CHARGES", [{ ID: "20", HEAD_ID: "1", TEXT: "freight" }]);
        mem.lookupImpl = (query, params) => {
            const table = /FROM\s+([A-Z0-9_]+)/i.exec(query)?.[1] ?? "";
            return mem.rows(table).filter((row) => row.HEAD_ID === params.value);
        };
        const drain = async () => {
            for (const table of sync.tables) await table.drainPendingChanges();
        };
        return { sync, mem, herp, cleanup, drain };
    }

    it("collects the children of a head right after the head's change event wrote it", async () => {
        const { sync, mem, herp, cleanup, drain } = await build({
            "heads.yml": heads,
            "lines.yml": child("lines", "LINES", "document.lines", 2, "heads"),
            "charges.yml": child("charges", "CHARGES", "document.charges", 3, "heads"),
        });
        const updates = jest.spyOn(herp, "update");

        mem.seed("HEADS", [{ ID: "1", TITLE: "Record 1" }]);
        mem.emit("HEADS", "1");
        await drain();

        const [record] = herp.all("docs", "record");
        expect(record?.values).toEqual(expect.objectContaining({
            externalId: "1",
            title: "Record 1",
            document: { lines: [{ text: "first" }, { text: "second" }], charges: [{ text: "freight" }] },
        }));
        // The head is created first, then the children write in their syncOrder: none misses its parent.
        expect(updates.mock.calls.map((call) => Object.keys((call[1] as { document?: Record<string, unknown> }).document ?? {})))
            .toEqual([["lines"], ["lines", "charges"]]);

        await sync.dispose();
        await cleanup();
    });

    it("leaves the children alone when the head's id query does not return the head", async () => {
        const { sync, mem, herp, cleanup, drain } = await build({
            "heads.yml": heads,
            "lines.yml": child("lines", "LINES", "document.lines", 2, "heads"),
        });
        const lookups = jest.spyOn(mem, "lookup");

        // Not visible yet (e.g. a record that is not released): the head's query filters it out.
        mem.seed("HEADS", []);
        mem.emit("HEADS", "1");
        await drain();

        expect(herp.size("docs", "record")).toBe(0);
        expect(lookups).not.toHaveBeenCalled();

        await sync.dispose();
        await cleanup();
    });

    it("does not follow a head without followParent: the children wait for their own change events", async () => {
        const { sync, mem, herp, cleanup, drain } = await build({
            "heads.yml": heads,
            "lines.yml": child("lines", "LINES", "document.lines", 2),
        });

        mem.seed("HEADS", [{ ID: "1", TITLE: "Record 1" }]);
        mem.emit("HEADS", "1");
        await drain();

        expect(herp.all("docs", "record")[0]?.values.document).toBeUndefined();

        await sync.dispose();
        await cleanup();
    });

    it("reports at boot a followParent that names no row table, and keeps the table without following", async () => {
        const errors: string[] = [];
        const err = jest.spyOn(console, "error").mockImplementation((...args) => {
            errors.push(args.join(" "));
        });
        const { sync, mem, herp, cleanup, drain } = await build({
            "heads.yml": heads,
            "lines.yml": child("lines", "LINES", "document.lines", 2, "headz"),
            "charges.yml": child("charges", "CHARGES", "document.charges", 3, "lines"),
        });
        err.mockRestore();

        expect(errors).toEqual(expect.arrayContaining([
            expect.stringMatching(/lines.*followParent "headz".*no table/),
            expect.stringMatching(/charges.*followParent "lines".*aggregate/),
        ]));
        expect(sync.tables.map((table) => table.name)).toEqual(["heads", "lines", "charges"]);

        mem.seed("HEADS", [{ ID: "1", TITLE: "Record 1" }]);
        mem.emit("HEADS", "1");
        await drain();
        expect(herp.all("docs", "record")[0]?.values.document).toBeUndefined();

        await sync.dispose();
        await cleanup();
    });
});

describe("Sync change events of one record from several tables", () => {
    /** Two tables that write the same record, like `orders` (V_BAUF) and `orders_status` (BAUF). */
    const orderTable = (name: string, table: string, column: string, field: string) => ({
        name,
        serviceName: "mem",
        table,
        entity: "masterdata__things",
        sync: {
            toHerp: {
                sources: {
                    main: {
                        all: `SELECT * FROM ${table}`,
                        count: `SELECT COUNT(*) FROM ${table}`,
                        id: `SELECT * FROM ${table} WHERE id = %id%`,
                    },
                },
                keys: { herp: "externalId", column: "ID" },
                mapping: [
                    { herp: "externalId", column: "ID", mandatory: true },
                    { herp: field, column },
                ],
            },
        },
    });

    it("creates one record when a new source record reports a change in two tables at once", async () => {
        const herp = new SlowHerpClient();
        const { path, cleanup } = await withTempConfigDir({
            "orders.yml": orderTable("orders", "ORDERS", "NAME", "name"),
            "ordersStatus.yml": orderTable("orders_status", "ORDER_HEAD", "STATUS", "status"),
        });
        const sync = new Sync(
            { services: [{ name: "mem", adapter: "inMemory" }], hashTable: { dialect: "sqlite", storage: ":memory:" } },
            { configurationPath: path, herp, valueFns: ValueFunctions.fromObject({}), retry: { attempts: 2, baseDelayMs: 1 } },
        );
        await sync.init();
        const mem = sync.adapter("mem") as InMemoryAdapter;
        mem.seed("ORDERS", [{ ID: 5, NAME: "new order" }]);
        mem.seed("ORDER_HEAD", [{ ID: 5, STATUS: "created" }]);

        mem.emit("ORDERS", "5");
        mem.emit("ORDER_HEAD", "5");
        await Promise.all(sync.tables.map((table) => table.drainPendingChanges()));

        const docs = herp.all("masterdata", "things");
        expect(docs).toHaveLength(1);
        expect(docs[0].values).toMatchObject({ externalId: 5, name: "new order", status: "created" });

        await sync.dispose();
        await cleanup();
    });
});
