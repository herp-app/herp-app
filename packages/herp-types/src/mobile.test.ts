import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as mobile from "./mobile.js";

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
            assert.ok(specifier.startsWith("."), `${file} imports the package "${specifier}"`);
            visit(new URL(specifier, url).pathname.slice(root.pathname.length));
        }
    };
    visit(entry);
    return seen;
}

describe("herp-types/mobile", () => {
    it("loads only Hid.js besides its own modules", () => {
        assert.deepEqual([...runtimeGraph("mobile.js")].sort(), ["Hid.js", "mobile.js", "utils/appCaller.js", "utils/mobileBridge.js", "utils/mobileConnection.js"]);
    });

    it("exports the shell's runtime API", () => {
        assert.deepEqual(Object.keys(mobile).sort(), [
            "MOBILE_API_PATH",
            "MOBILE_BRIDGE_MAX_MESSAGE_BYTES",
            "MOBILE_BRIDGE_VERSION",
            "MOBILE_CONNECTION_MAX_BYTES",
            "MOBILE_CONNECTION_MAX_NAME_LENGTH",
            "MOBILE_CONNECTION_MAX_SSID_BYTES",
            "MOBILE_CONNECTION_VERSION",
            "MOBILE_OPEN_EXTERNAL_PROTOCOLS",
            "MOBILE_PAGE_PATH",
            "MOBILE_SCREEN_KINDS",
            "TENANT_HEADER",
            "parseMobileConnection",
            "parseMobilePageMessage",
            "parseMobileShellMessage",
        ]);
        assert.equal(mobile.TENANT_HEADER, "x-tenant");
    });
});
