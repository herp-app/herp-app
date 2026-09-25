import Fs from "node:fs/promises";
import Path from "node:path";
import Os from "node:os";
import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import RunReport, { MAX_ENTRIES_PER_TABLE } from "./RunReport.js";

describe("RunReport", () => {
    let dir: string;

    beforeEach(async () => {
        dir = await Fs.mkdtemp(Path.join(Os.tmpdir(), "integrator-report-"));
    });
    afterEach(async () => {
        await Fs.rm(dir, { recursive: true, force: true });
    });

    function entry(table: string, message: string) {
        return {
            table,
            direction: "toHerp" as const,
            rowId: "1",
            kind: "resolveFallback",
            message,
        };
    }

    it("writes one CSV per table and returns rows without drops", async () => {
        const report = new RunReport("run-1");
        report.add(entry("alpha", "a1"));
        report.add(entry("alpha", "a2"));
        report.add(entry("beta", "b1"));

        const written = await report.write(dir);
        expect(written).toHaveLength(2);
        const alpha = written.find((w) => w.table === "alpha")!;
        expect(alpha.rows).toBe(2);
        expect(alpha.droppedRows).toBe(0);
        const csv = await Fs.readFile(alpha.path, "utf8");
        expect(csv).not.toContain("reportTruncated");
    });

    it("caps entries per table, counts drops and appends a reportTruncated footer", async () => {
        const report = new RunReport("run-2");
        const extra = 25;
        for (let i = 0; i < MAX_ENTRIES_PER_TABLE + extra; i++) {
            report.add(entry("big", `row ${i}`));
        }
        // an unrelated table is not affected by big's cap
        report.add(entry("small", "s1"));

        const written = await report.write(dir);
        const big = written.find((w) => w.table === "big")!;
        expect(big.rows).toBe(MAX_ENTRIES_PER_TABLE);
        expect(big.droppedRows).toBe(extra);

        const csv = await Fs.readFile(big.path, "utf8");
        const lines = csv.trim().split("\n");
        // header + capped rows + truncation footer
        expect(lines).toHaveLength(1 + MAX_ENTRIES_PER_TABLE + 1);
        expect(lines[lines.length - 1]).toContain("reportTruncated");
        expect(lines[lines.length - 1]).toContain(String(extra));

        const small = written.find((w) => w.table === "small")!;
        expect(small.rows).toBe(1);
        expect(small.droppedRows).toBe(0);
    });

    it("writes nothing when no entries were collected", async () => {
        const report = new RunReport("run-3");
        expect(await report.write(dir)).toEqual([]);
    });

    it("collapses identical events into one entry with a count", async () => {
        const report = new RunReport("run-dedupe");
        const sink = report.scoped("t", "toHerp", "1");
        for (let i = 0; i < 5; i++) {
            sink.add({ kind: "resolveFallback", field: "username", value: "ghost", message: "no match" });
        }
        report.scoped("t", "toHerp", "2").add({ kind: "resolveFallback", field: "username", value: "other", message: "no match" });

        const dir = await Fs.mkdtemp(Path.join(Os.tmpdir(), "runreport-dedupe-"));
        const written = await report.write(dir);
        expect(written).toHaveLength(1);
        expect(written[0].rows).toBe(2);
        const lines = (await Fs.readFile(written[0].path, "utf8")).trim().split("\n");
        expect(lines).toHaveLength(3);
        expect(lines[1].endsWith(",5")).toBe(true);
        expect(lines[2].endsWith(",1")).toBe(true);
        await Fs.rm(dir, { recursive: true, force: true });
    });
});
