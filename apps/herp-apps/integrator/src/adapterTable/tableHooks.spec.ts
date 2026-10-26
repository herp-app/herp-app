import Fs from "node:fs/promises";
import Os from "node:os";
import Path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import { loadTableHooks, validateTableHooks, tableHookEngine } from "./tableHooks.js";

describe("validateTableHooks", () => {
    it("accepts a module with both hooks", () => {
        const mod = { prepareRun: async () => ({}), deriveValues: async () => undefined };
        expect(validateTableHooks(mod, "x.cjs")).toBe(mod);
    });

    it("accepts a module with only deriveValues", () => {
        expect(() => validateTableHooks({ deriveValues: async () => undefined }, "x.cjs")).not.toThrow();
    });

    it("rejects a module exporting neither hook, naming the file", () => {
        expect(() => validateTableHooks({}, "configuration/broken.cjs")).toThrow(/configuration\/broken\.cjs/);
    });

    it("rejects non-function hooks", () => {
        expect(() => validateTableHooks({ prepareRun: 42 }, "x.cjs")).toThrow(/"prepareRun" must be a function/);
        expect(() => validateTableHooks({ deriveValues: "nope" }, "x.cjs")).toThrow(/"deriveValues" must be a function/);
    });

    it("rejects non-object exports", () => {
        expect(() => validateTableHooks(null, "x.cjs")).toThrow(/must be an object/);
    });

    it("accepts an optional finishRun next to the row hooks", () => {
        const mod = { deriveValues: async () => undefined, finishRun: async () => undefined };
        expect(validateTableHooks(mod, "x.cjs")).toBe(mod);
    });

    it("rejects a non-function finishRun and a module with only finishRun", () => {
        expect(() => validateTableHooks({ deriveValues: async () => undefined, finishRun: 1 }, "x.cjs")).toThrow(
            /"finishRun" must be a function/,
        );
        expect(() => validateTableHooks({ finishRun: async () => undefined }, "x.cjs")).toThrow(
            /at least one of prepareRun \/ deriveValues/,
        );
    });
});

describe("loadTableHooks", () => {
    let dir: string;
    beforeAll(async () => {
        dir = await Fs.mkdtemp(Path.join(Os.tmpdir(), "integrator-hooks-"));
    });
    afterAll(async () => {
        await Fs.rm(dir, { recursive: true, force: true });
    });

    it("returns undefined for a missing file (table runs without hooks)", () => {
        expect(loadTableHooks(Path.join(dir, "missing.cjs"))).toBeUndefined();
    });

    it("loads a valid cjs module", async () => {
        const file = Path.join(dir, "valid.cjs");
        await Fs.writeFile(file, "module.exports = { deriveValues: async () => ({ values: { a: 1 } }) };");
        const mod = loadTableHooks(file);
        expect(typeof mod?.deriveValues).toBe("function");
    });

    it("throws a boot validation error naming the file for an invalid module", async () => {
        const file = Path.join(dir, "invalid.cjs");
        await Fs.writeFile(file, "module.exports = { somethingElse: true };");
        expect(() => loadTableHooks(file)).toThrow(new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    });

    it("throws (naming the file) when the module does not even load", async () => {
        const file = Path.join(dir, "syntax-error.cjs");
        await Fs.writeFile(file, "module.exports = {");
        expect(() => loadTableHooks(file)).toThrow(/syntax-error\.cjs/);
    });
});

describe("tableHookEngine", () => {
    it("exposes the cluster-key mechanics of the cluster engine", () => {
        const rules = {
            normalizeLabel: (label: string) => label.toLowerCase().split(/\s+/).filter((t) => t.length >= 2),
            genericKeyTokens: ["schild"],
        };
        // generic first token -> two-token key; specific token -> one-token key
        expect(tableHookEngine.clusterKeyForLabel("Schild Alu 130x130", rules)).toBe("schild alu");
        expect(tableHookEngine.clusterKeyForLabel("Hinweisschild Alu", rules)).toBe("hinweisschild");
    });
});
