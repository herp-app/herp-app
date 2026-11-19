import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * @file Spec that a TextField with `type="search"` shows no browser clear button: Chrome and Safari
 * draw their own "×" in a search input, next to the clear button a caller puts in `endAdornment`.
 * jsdom draws no such button, so the spec reads the rules from the CSS Module.
 */

/** The declarations of the rule whose selector list names the pseudo element. */
function declarationsFor(pseudo: string): string {
    // Vitest runs in the package folder; jsdom gives `import.meta.url` no file scheme.
    const css = readFileSync(join(process.cwd(), "src/components/TextField/TextField.module.css"), "utf-8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = new RegExp(`\\.input::${pseudo}[^{]*\\{([^}]*)\\}`).exec(css);
    if (!rule) throw new Error(`TextField.module.css has no rule for .input::${pseudo}`);
    return rule[1];
}

describe("TextField search input", () => {
    it.each(["-webkit-search-cancel-button", "-webkit-search-decoration"])("hides the browser's %s", (pseudo) => {
        const declarations = declarationsFor(pseudo);
        expect(declarations).toMatch(/(^|[;\s])display:\s*none/);
        expect(declarations).toMatch(/(^|[;\s])appearance:\s*none/);
    });
});
