import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * @file Checks that every herp token a CSS module of the web uses (`var(--herp-…)`) exists in the
 * token CSS of herp-ui. A token that does not exist makes the browser drop the whole declaration
 * without a warning, for example a width of 0, and the CSS lint does not see it. (The calendar's
 * hour column had `--herp-space-7`, which does not exist, and was 0 px wide.)
 */

const WEB_SRC = join(__dirname, "..");
const TOKENS = join(__dirname, "../../../../packages/herp-ui/src/tokens/tokens.css");

function cssFilesOf(folder: string): string[] {
    return readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        if (statSync(path).isDirectory()) return cssFilesOf(path);
        return name.endsWith(".css") ? [path] : [];
    });
}

describe("herp tokens in the CSS of the web", () => {
    it("uses only tokens that exist", () => {
        const defined = new Set(readFileSync(TOKENS, "utf8").match(/--herp-[a-z0-9-]+(?=\s*:)/g) ?? []);
        const missing: string[] = [];
        for (const file of cssFilesOf(WEB_SRC)) {
            const used = new Set(readFileSync(file, "utf8").match(/(?<=var\()--herp-[a-z0-9-]+/g) ?? []);
            for (const token of used) {
                if (!defined.has(token)) missing.push(`${relative(WEB_SRC, file)}: ${token}`);
            }
        }
        expect(missing).toEqual([]);
    });
});
