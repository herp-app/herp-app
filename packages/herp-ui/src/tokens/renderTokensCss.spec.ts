import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as Path from "path";
import { describe, expect, it } from "vitest";
import { herpTokens, type HerpTokens } from "./tokens";
import { flattenTokens, renderTokensCss, TOKEN_PREFIX } from "./renderTokensCss";

/**
 * @file Specs of the token pipeline: custom property naming (`flattenTokens`), the block structure
 * of the generated CSS (base, light, dark, densities, all inside `@layer herp.tokens`), and a stale
 * check that the committed `tokens.css` is exactly what `tokens.ts` renders today.
 */

/** One `selector, selector { … }` block of the generated CSS. */
interface CssBlock {
    selectors: string[];
    declarations: string[];
}

const LAYER_OPEN = "@layer herp.tokens {";

/**
 * Splits generated CSS into its blocks. Fails when anything sits outside `@layer herp.tokens`, or
 * when the layer holds anything but blocks separated by blank lines.
 */
function parseBlocks(css: string): CssBlock[] {
    const headerEnd = css.indexOf(" */\n");
    expect(css.startsWith("/**\n"), "tokens CSS starts with its @file comment").toBe(true);
    expect(headerEnd, "tokens CSS closes its @file comment").toBeGreaterThan(0);
    const body = css.slice(headerEnd + " */\n".length);
    expect(body.startsWith(`${LAYER_OPEN}\n`), "everything after the comment opens @layer herp.tokens").toBe(true);
    expect(body.endsWith("\n}\n"), "the layer closes on the last line").toBe(true);

    const inner = body.slice(LAYER_OPEN.length + 1, body.length - "\n}\n".length);
    const chunks = inner.split("\n\n");
    return chunks.map((chunk) => {
        const match = /^ {2}([^{}]+) \{\n([^{}]*)\n {2}\}$/.exec(chunk);
        expect(match, `a well-formed block inside the layer:\n${chunk}`).not.toBeNull();
        const [, selectorText, declarationText] = match as RegExpExecArray;
        return {
            selectors: selectorText.split(",").map((selector) => selector.trim()),
            declarations: declarationText.split("\n").map((line) => line.trim().replace(/;$/, "")),
        };
    });
}

/** `[name, value]` pairs as the declarations the renderer writes. */
function asDeclarations(entries: ReadonlyArray<[string, string]>): string[] {
    return entries.map(([name, value]) => `${name}: ${value}`);
}

const sampleTokens: HerpTokens = {
    base: {
        space: { "1-5": "12px" },
        size: { controlHeightSmall: "32px" },
    },
    themes: {
        light: { color: { textMuted: "light-muted" } },
        dark: { color: { textMuted: "dark-muted" } },
    },
    densities: {
        comfortable: { size: { controlHeight: "48px" } },
        dense: { size: { controlHeight: "28px" } },
    },
};

describe("flattenTokens", () => {
    it("prefixes every property with --herp", () => {
        expect(TOKEN_PREFIX).toBe("--herp");
        for (const [name] of flattenTokens(herpTokens.base)) {
            expect(name.startsWith("--herp-")).toBe(true);
        }
    });

    it("turns camelCase keys into kebab-case", () => {
        expect(flattenTokens({ size: { controlHeightSmall: "32px", toolbarHeight: "60px" } })).toEqual([
            ["--herp-size-control-height-small", "32px"],
            ["--herp-size-toolbar-height", "60px"],
        ]);
    });

    it("keeps digits and dashes of keys such as 1-5", () => {
        expect(flattenTokens({ space: { "0-5": "4px", "1-5": "12px" }, elevation: { "24": "none" } })).toEqual([
            ["--herp-space-0-5", "4px"],
            ["--herp-space-1-5", "12px"],
            ["--herp-elevation-24", "none"],
        ]);
    });

    it("joins nested groups such as the text styles along their path", () => {
        expect(flattenTokens({ text: { bodyStrong: { size: "14px", lineHeight: "20px", letterSpacing: "0.01em" } } })).toEqual([
            ["--herp-text-body-strong-size", "14px"],
            ["--herp-text-body-strong-line-height", "20px"],
            ["--herp-text-body-strong-letter-spacing", "0.01em"],
        ]);
    });

    it("names the real tokens the components rely on", () => {
        const base = new Map(flattenTokens(herpTokens.base));
        expect(base.get("--herp-space-1-5")).toBe(herpTokens.base.space["1-5"]);
        expect(base.get("--herp-size-control-height-small")).toBe(herpTokens.base.size.controlHeightSmall);
        expect(base.get("--herp-text-body-strong-line-height")).toBe(herpTokens.base.text.bodyStrong.lineHeight);
        expect(base.get("--herp-text-input-size")).toBe(herpTokens.base.text.input.size);

        const light = new Map(flattenTokens(herpTokens.themes.light));
        expect(light.get("--herp-color-text-muted")).toBe(herpTokens.themes.light.color.textMuted);
        expect(light.get("--herp-color-focus-ring")).toBe(herpTokens.themes.light.color.focusRing);
    });
});

describe("renderTokensCss", () => {
    it("writes base, light, dark and one block per density, in that order", () => {
        const blocks = parseBlocks(renderTokensCss(sampleTokens));
        expect(blocks.map((block) => block.selectors)).toEqual([
            [":root"],
            [":root", "[data-theme=\"light\"]"],
            ["[data-theme=\"dark\"]"],
            ["[data-density=\"comfortable\"]"],
            ["[data-density=\"dense\"]"],
        ]);
    });

    it("fills each block with its group and sets color-scheme per theme", () => {
        const [base, light, dark, comfortable, dense] = parseBlocks(renderTokensCss(sampleTokens));
        expect(base.declarations).toEqual(["--herp-space-1-5: 12px", "--herp-size-control-height-small: 32px"]);
        expect(light.declarations).toEqual(["color-scheme: light", "--herp-color-text-muted: light-muted"]);
        expect(dark.declarations).toEqual(["color-scheme: dark", "--herp-color-text-muted: dark-muted"]);
        expect(comfortable.declarations).toEqual(["--herp-size-control-height: 48px"]);
        expect(dense.declarations).toEqual(["--herp-size-control-height: 28px"]);
    });

    it("renders the real tokens with the same structure", () => {
        const blocks = parseBlocks(renderTokensCss(herpTokens));
        expect(blocks.map((block) => block.selectors)).toEqual([
            [":root"],
            [":root", "[data-theme=\"light\"]"],
            ["[data-theme=\"dark\"]"],
            ["[data-density=\"comfortable\"]"],
        ]);
        const [base, light, dark, comfortable] = blocks;
        expect(base.declarations).toEqual(asDeclarations(flattenTokens(herpTokens.base)));
        expect(light.declarations).toEqual(["color-scheme: light", ...asDeclarations(flattenTokens(herpTokens.themes.light))]);
        expect(dark.declarations).toEqual(["color-scheme: dark", ...asDeclarations(flattenTokens(herpTokens.themes.dark))]);
        expect(comfortable.declarations).toEqual(asDeclarations(flattenTokens(herpTokens.densities.comfortable)));
    });
});

describe("tokens.css", () => {
    it("is up to date with tokens.ts", () => {
        const committedPath = Path.join(Path.dirname(fileURLToPath(import.meta.url)), "tokens.css");
        const committed = readFileSync(committedPath, "utf8");
        expect(
            committed,
            "src/tokens/tokens.css is stale: tokens.ts changed without regenerating it — run `pnpm --filter herp-ui tokens`",
        ).toBe(renderTokensCss(herpTokens));
    });
});
