import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as Path from "path";
import { describe, expect, it } from "vitest";
import { herpTokens } from "../../tokens/tokens";

/**
 * @file Specs of the FieldRow column rule: a left label takes 2/5 of the row but never more than the
 * `labelColumnMax` token, so on a wide card (ultra-wide screens) the value stays close to its label
 * (designer, 2026-11-19). Read from the stylesheet, since jsdom does not lay out grids.
 */

const css = readFileSync(Path.join(Path.dirname(fileURLToPath(import.meta.url)), "FieldRow.module.css"), "utf8");

/** The `grid-template-columns` of the left row (the first `.row` rule). */
const leftColumns = (): string => {
    const rowRule = /\.row \{([^}]*)\}/.exec(css);
    expect(rowRule, "FieldRow.module.css has a .row rule").not.toBeNull();
    const columns = /grid-template-columns:\s*([^;]+);/.exec((rowRule as RegExpExecArray)[1]);
    expect(columns, ".row sets grid-template-columns").not.toBeNull();
    return (columns as RegExpExecArray)[1].trim();
};

describe("FieldRow label column", () => {
    it("has a size token for the widest label column", () => {
        expect(herpTokens.base.size?.labelColumnMax).toBe("240px");
    });

    it("caps the label column at 2/5 of the row or the token, whichever is smaller", () => {
        expect(leftColumns()).toBe("minmax(0, min(40%, var(--herp-size-label-column-max))) minmax(0, 1fr)");
    });
});
