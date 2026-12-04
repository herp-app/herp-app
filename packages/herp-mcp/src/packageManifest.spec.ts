import { describe, expect, it } from "@jest/globals";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * @file Spec of the package manifest: every package the built code imports at runtime is listed in
 * `dependencies`. An app image is installed with `pnpm install --prod`, which links neither the dev
 * nor the peer dependencies of a workspace package. A runtime import that is only one of those makes
 * the app crash at start with ERR_MODULE_NOT_FOUND. A type-only import is erased by the build and
 * needs no dependency.
 */

/** The package folder; jest runs with it as the working directory. */
const ROOT = process.cwd();

interface IManifest {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
}

/** `import ... from "x"` and `export ... from "x"` statements that are not type-only, with their specifier. */
const RUNTIME_IMPORT = /^(?:import|export)\s+(?!type\b)[^;]*?\sfrom\s+["']([^"']+)["']/gm;
/** `import "x"`, for its side effect. */
const SIDE_EFFECT_IMPORT = /^import\s+["']([^"']+)["']/gm;

/** The package a specifier names: `@scope/name/sub/path` gives `@scope/name`. None for a relative path or a node builtin. */
function packageOf(specifier: string): string | undefined {
    if (specifier.startsWith(".") || specifier.startsWith("node:")) return undefined;
    const parts = specifier.split("/");
    return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** The packages the sources import at runtime, specs left out. */
function runtimePackages(): string[] {
    const packages = new Set<string>();
    const sources = readdirSync(join(ROOT, "src")).filter((file) => file.endsWith(".ts") && !file.includes(".spec."));
    for (const file of sources) {
        const text = readFileSync(join(ROOT, "src", file), "utf8");
        for (const pattern of [RUNTIME_IMPORT, SIDE_EFFECT_IMPORT]) {
            for (const match of text.matchAll(pattern)) {
                const name = packageOf(match[1]);
                if (name) packages.add(name);
            }
        }
    }
    return [...packages].sort();
}

describe("the package manifest", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as IManifest;

    it("finds the runtime imports of the sources", () => {
        expect(runtimePackages()).toEqual(["@modelcontextprotocol/sdk", "herp-connect"]);
    });

    it.each(runtimePackages())("lists %s in dependencies, so a production install links it", (name) => {
        expect(Object.keys(manifest.dependencies ?? {})).toContain(name);
    });

    it("keeps the MCP SDK a peer too, so an app and the package share one McpServer", () => {
        expect(manifest.peerDependencies?.["@modelcontextprotocol/sdk"]).toBe(manifest.dependencies?.["@modelcontextprotocol/sdk"]);
    });
});
