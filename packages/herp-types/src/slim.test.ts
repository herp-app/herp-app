import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as slim from "./slim.js";

/**
 * @file Guards the `herp-types/slim` entry: its runtime module graph stays within the hid module,
 * the app caller headers and the workflow task readers, all free of runtime dependencies.
 */

/** The entry loads no package at runtime. */
const ALLOWED_PACKAGES: string[] = [];

/** Relative specifiers of the value (non-type-only) imports and re-exports of a module's source. */
function runtimeImports(source: string): string[] {
    const statements = source.match(/^(?:import|export)\b[^;]*?\bfrom\s*["'][^"']+["'];?/gms) ?? [];
    const bare = source.match(/^import\s*["'][^"']+["'];?/gm) ?? [];
    return [...statements, ...bare]
        .filter(statement => !/^(?:import|export)\s+type\b/.test(statement))
        .map(statement => /["']([^"']+)["'];?$/.exec(statement)?.[1] ?? "");
}

/** Every module the entry loads at runtime, as paths relative to `src`. */
function runtimeGraph(entry: string): Set<string> {
    const root = new URL("./", import.meta.url);
    const seen = new Set<string>();
    const visit = (file: string): void => {
        if (seen.has(file)) return;
        seen.add(file);
        const url = new URL(file.replace(/\.js$/, ".ts"), root);
        for (const specifier of runtimeImports(readFileSync(url, "utf8"))) {
            if (ALLOWED_PACKAGES.includes(specifier)) {
                seen.add(specifier);
                continue;
            }
            assert.ok(specifier.startsWith("."), `${file} imports the package "${specifier}"`);
            visit(new URL(specifier, url).pathname.slice(root.pathname.length));
        }
    };
    visit(entry);
    return seen;
}

describe("herp-types/slim", () => {
    it("loads only dependency-free modules", () => {
        assert.deepEqual([...runtimeGraph("slim.js")].sort(), ["hid/contentType.js", "hid/getHid.js", "hid/hid.js", "hid/index.js", "slim.js", "utils/appCaller.js", "utils/workflowTask.js", "utils/workflowTaskCapture.js"]);
    });

    it("exports the tenant header", () => {
        assert.equal(slim.TENANT_HEADER, "x-tenant");
    });
});
