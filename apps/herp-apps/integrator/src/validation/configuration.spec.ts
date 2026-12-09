import Fs from "node:fs";
import Path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { describe, it, expect } from "@jest/globals";
import { loadTableHooks } from "../adapterTable/tableHooks.js";
import { validateSyncTable } from "./validateSyncTable.js";

/**
 * Boot-time surprises caught in CI: every yml in configuration/ must pass the
 * same validation Sync._loadDefinitions runs at startup, and every `valueFnc`
 * a yml references must actually exist in configuration/sync.cjs — a missing
 * function is only a console warning at runtime (silent pass-through), which
 * is exactly how the archived production config shipped broken tax and
 * username transforms. A `followParent` must name a row table that syncs to herp.
 *
 * config.json is deliberately NOT touched here: it holds credentials and is
 * not versioned, so CI never sees it.
 */

const here = Path.dirname(fileURLToPath(import.meta.url));
const configurationDir = Path.join(here, "..", "..", "configuration");
const require = createRequire(import.meta.url);

function collectValueFncNames(node: unknown, found: Set<string>): void {
    if (Array.isArray(node)) {
        for (const item of node) collectValueFncNames(item, found);
        return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === "valueFnc" && typeof value === "string") found.add(value);
        else collectValueFncNames(value, found);
    }
}

describe("configuration yml files", () => {
    // The sync configs are DOMAIN configuration and deliberately unversioned in
    // this repo (deployment provides them). On a machine that has them, this
    // spec validates every file; a checkout without them passes vacuously.
    const files = Fs.existsSync(configurationDir)
        ? Fs.readdirSync(configurationDir).filter((f) => /\.ya?ml$/i.test(f))
        : [];

    it("skips gracefully when no domain configs are present", () => {
        expect(Array.isArray(files)).toBe(true);
    });

    if (files.length === 0) return;

    it.each(files)("%s validates against the schema", (file) => {
        const raw = yaml.load(Fs.readFileSync(Path.join(configurationDir, file), "utf8"));
        expect(() => validateSyncTable(raw, file)).not.toThrow();
    });

    it.each(files)("%s only references value functions that exist in sync.cjs", (file) => {
        const raw = yaml.load(Fs.readFileSync(Path.join(configurationDir, file), "utf8"));
        const referenced = new Set<string>();
        collectValueFncNames(raw, referenced);
        if (referenced.size === 0) return;

        const fns = require(Path.join(configurationDir, "sync.cjs")) as Record<string, unknown>;
        for (const name of referenced) {
            if (typeof fns[name] !== "function") {
                throw new Error(
                    `${file}: valueFnc "${name}" is not exported by configuration/sync.cjs — it would silently pass values through at runtime`,
                );
            }
        }
    });

    it.each(files)("%s: a declared hooks module exists and loads cleanly", (file) => {
        const raw = yaml.load(Fs.readFileSync(Path.join(configurationDir, file), "utf8"));
        const table = validateSyncTable(raw, file);
        if (!table.hooks) return;
        // Boot only warns on a MISSING hooks file (unversioned domain config),
        // but on a machine that has the config dir the module must be there
        // and pass the shape validation — a broken module would silently drop
        // the table at boot.
        const hooks = loadTableHooks(Path.join(configurationDir, table.hooks));
        expect(hooks).toBeDefined();
    });

    it("every table has a unique name", () => {
        const names = files.map((file) => {
            const raw = yaml.load(Fs.readFileSync(Path.join(configurationDir, file), "utf8"));
            return validateSyncTable(raw, file).name;
        });
        expect(new Set(names).size).toBe(names.length);
    });

    it("every followParent names a row table that syncs to herp", () => {
        // Boot only logs a name that misses (the table then does not follow): a typo would leave
        // the children of a live change behind without a failing run.
        const tables = files.map((file) => validateSyncTable(yaml.load(Fs.readFileSync(Path.join(configurationDir, file), "utf8")), file));
        const wrong = tables.flatMap((table) => {
            const parentName = table.sync.toHerp?.aggregate?.followParent;
            if (parentName === undefined) return [];
            const parent = tables.find((candidate) => candidate.name === parentName);
            return parent?.sync.toHerp && !parent.sync.toHerp.aggregate ? [] : [`${table.name}: followParent "${parentName}"`];
        });
        expect(wrong).toEqual([]);
    });
});
