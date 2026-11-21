import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * @file Spec that a nested Grid item does not take the spans of an outer item: custom properties
 * inherit, so an inner item with only `xs={12}` would be half wide under an outer `md={6}`. Every
 * child of a container resets the span variables (an item's own inline spans still win), as MUI
 * keeps nested grids apart. jsdom lays out no grid, so the spec reads the rule from the CSS Module.
 */

const BREAKPOINTS = ["xs", "sm", "md", "lg", "xl"];

/** The declarations of the rule for the children of a container. */
function childDeclarations(): string {
    // Vitest runs in the package folder; jsdom gives `import.meta.url` no file scheme.
    const css = readFileSync(join(process.cwd(), "src/components/Grid/Grid.module.css"), "utf-8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
    const rule = /\.container\s*>\s*\*\s*\{([^}]*)\}/.exec(css);
    if (!rule) throw new Error("Grid.module.css has no rule for the children of a container");
    return rule[1];
}

describe("Grid nesting", () => {
    it.each(BREAKPOINTS)("resets --herp-grid-%s on every child of a container", (breakpoint) => {
        expect(childDeclarations()).toMatch(new RegExp(`--herp-grid-${breakpoint}:\\s*initial`));
    });
});
