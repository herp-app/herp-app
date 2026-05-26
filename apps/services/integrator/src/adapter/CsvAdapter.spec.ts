import Fs from "node:fs/promises";
import Path from "node:path";
import Os from "node:os";
import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import CsvAdapter, { parseCsv, serializeCsv } from "./CsvAdapter.js";

describe("parseCsv", () => {
    it("parses a basic header + rows", () => {
        const { header, rows } = parseCsv("ID,NAME\n1,foo\n2,bar\n");
        expect(header).toEqual(["ID", "NAME"]);
        expect(rows).toEqual([
            { ID: 1, NAME: "foo" },
            { ID: 2, NAME: "bar" },
        ]);
    });

    it("supports quoted fields with commas", () => {
        const { rows } = parseCsv(`ID,NAME\n1,"foo, bar"\n`);
        expect(rows[0]).toEqual({ ID: 1, NAME: "foo, bar" });
    });

    it("coerces booleans, numbers, null", () => {
        const { rows } = parseCsv("A,B,C,D\n1,true,false,null\n");
        expect(rows[0]).toEqual({ A: 1, B: true, C: false, D: null });
    });

    it("supports custom delimiter", () => {
        const { rows } = parseCsv("ID;NAME\n1;foo\n", ";");
        expect(rows).toEqual([{ ID: 1, NAME: "foo" }]);
    });
});

describe("serializeCsv", () => {
    it("writes header + rows in column order", () => {
        const csv = serializeCsv(["ID", "NAME"], [
            { ID: 1, NAME: "foo" },
            { ID: 2, NAME: "bar" },
        ]);
        expect(csv).toBe("ID,NAME\n1,foo\n2,bar\n");
    });

    it("quotes values containing delimiter or quote", () => {
        const csv = serializeCsv(["ID", "NAME"], [{ ID: 1, NAME: 'a, "b"' }]);
        expect(csv).toBe(`ID,NAME\n1,"a, ""b"""\n`);
    });

    it("round-trips: parse(serialize(x)) === x", () => {
        const original = [{ ID: 1, NAME: "x" }, { ID: 2, NAME: "y" }];
        const text = serializeCsv(["ID", "NAME"], original);
        const { rows } = parseCsv(text);
        expect(rows).toEqual(original);
    });
});

describe("CsvAdapter (capabilities)", () => {
    it("local path → write enabled", () => {
        const a = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "/tmp/somewhere",
        });
        expect(a.capabilities).toEqual({ read: true, write: true, changeFeed: false });
    });

    it("https URL → write disabled", () => {
        const a = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "https://example.com/data/",
        });
        expect(a.capabilities.write).toBe(false);
    });

    it("polling enables changeFeed", () => {
        const a = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "https://example.com/",
            pollIntervalMs: 5000,
        });
        expect(a.capabilities.changeFeed).toBe(true);
    });
});

describe("CsvAdapter (read paths)", () => {
    function buildAdapter(): CsvAdapter {
        const csv = "ID,NAME,GROUPID\n1,Anna,10\n2,Bob,10\n3,Carla,20\n";
        const adapter = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "/tmp/whatever",
        });
        adapter.loadFromString("PEOPLE", csv);
        return adapter;
    }

    it("pageAll returns rows in order, respects skip+limit", async () => {
        const a = buildAdapter();
        const page = await a.pageAll("SELECT * FROM PEOPLE", 1, 1);
        expect(page).toEqual([{ ID: 2, NAME: "Bob", GROUPID: 10 }]);
    });

    it("count returns the row total", async () => {
        const a = buildAdapter();
        expect(await a.count("SELECT COUNT(*) FROM PEOPLE")).toBe(3);
    });

    it("getById matches the idColumn", async () => {
        const a = buildAdapter();
        const r = await a.getById("SELECT * FROM PEOPLE WHERE id = %id%", 2);
        expect(r?.NAME).toBe("Bob");
    });

    it("lookup filters by WHERE col=%value%", async () => {
        const a = buildAdapter();
        const r = await a.lookup("SELECT * FROM PEOPLE WHERE GROUPID = %value%", { value: 10 });
        expect(r.map((row) => row.NAME)).toEqual(["Anna", "Bob"]);
    });

    it("uses the fetcher override for remote sources", async () => {
        const adapter = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "https://example.com/data/",
        });
        adapter.fetcher = async (loc) => {
            expect(loc).toBe("https://example.com/data/PEOPLE.csv");
            return "ID,NAME\n1,From-Remote\n";
        };
        expect(await adapter.count("SELECT COUNT(*) FROM PEOPLE")).toBe(1);
    });
});

describe("CsvAdapter (write paths)", () => {
    let dir: string;

    beforeEach(async () => {
        dir = await Fs.mkdtemp(Path.join(Os.tmpdir(), "csv-adapter-test-"));
    });
    afterEach(async () => {
        await Fs.rm(dir, { recursive: true, force: true });
    });

    it("insert writes a new row to disk and preserves header order", async () => {
        const file = Path.join(dir, "PEOPLE.csv");
        await Fs.writeFile(file, "ID,NAME,GROUPID\n1,Anna,10\n");
        const a = new CsvAdapter({ name: "csv", adapter: "csv", location: dir });

        await a.insert("INSERT INTO PEOPLE (%fields%) VALUES (%fieldValues%)", {
            ID: 2,
            NAME: "Bob",
            GROUPID: 10,
        });

        const content = await Fs.readFile(file, "utf8");
        expect(content).toBe("ID,NAME,GROUPID\n1,Anna,10\n2,Bob,10\n");
    });

    it("update mutates an existing row and rewrites the file", async () => {
        const file = Path.join(dir, "PEOPLE.csv");
        await Fs.writeFile(file, "ID,NAME,GROUPID\n1,Anna,10\n2,Bob,10\n");
        const a = new CsvAdapter({ name: "csv", adapter: "csv", location: dir });

        await a.update(
            "UPDATE PEOPLE SET %fields% WHERE id = %id%",
            ["NAME=?", "GROUPID=?"],
            ["Bobby", 99],
            2,
        );

        const content = await Fs.readFile(file, "utf8");
        expect(content).toBe("ID,NAME,GROUPID\n1,Anna,10\n2,Bobby,99\n");
    });

    it("insert into a missing file creates the file from the field object", async () => {
        const file = Path.join(dir, "NEW.csv");
        const a = new CsvAdapter({ name: "csv", adapter: "csv", location: dir });

        await a.insert("INSERT INTO NEW (%fields%) VALUES (%fieldValues%)", {
            ID: 1,
            NAME: "fresh",
        });

        const content = await Fs.readFile(file, "utf8");
        expect(content).toBe("ID,NAME\n1,fresh\n");
    });

    it("quotes values containing commas when persisted", async () => {
        const file = Path.join(dir, "PEOPLE.csv");
        await Fs.writeFile(file, "ID,NAME\n");
        const a = new CsvAdapter({ name: "csv", adapter: "csv", location: dir });

        await a.insert("INSERT INTO PEOPLE (%fields%) VALUES (%fieldValues%)", {
            ID: 1,
            NAME: "Last, First",
        });

        const content = await Fs.readFile(file, "utf8");
        expect(content).toBe(`ID,NAME\n1,"Last, First"\n`);
    });

    it("refuses to write when the source is remote", async () => {
        const a = new CsvAdapter({
            name: "csv",
            adapter: "csv",
            location: "https://example.com/data/",
        });
        await expect(
            a.insert("INSERT INTO PEOPLE (%fields%) VALUES (%fieldValues%)", { ID: 1 }),
        ).rejects.toThrow(/read-only/);
        await expect(a.update("UPDATE PEOPLE SET %fields% WHERE id = %id%", ["NAME=?"], ["x"], 1))
            .rejects.toThrow(/read-only/);
    });

    it("exists works through the write API too", async () => {
        const file = Path.join(dir, "PEOPLE.csv");
        await Fs.writeFile(file, "ID,NAME\n1,Anna\n");
        const a = new CsvAdapter({ name: "csv", adapter: "csv", location: dir });
        expect(await a.exists("SELECT * FROM PEOPLE WHERE id = %id%", 1)).toBe(true);
        expect(await a.exists("SELECT * FROM PEOPLE WHERE id = %id%", 2)).toBe(false);
    });
});
