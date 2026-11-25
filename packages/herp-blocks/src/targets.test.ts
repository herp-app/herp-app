import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IBlock } from "./types.js";
import type { BlockRenderers } from "./targets.js";
import { isBlockOf, renderBlock } from "./targets.js";

/**
 * @file Specs of the runtime half of the targets: which blocks a target
 * renders, and the dispatch to a target's renderer map.
 */

const pdf = {
    text: (block, prefix: string) => `${prefix}text:${typeof block.value === "string" ? block.value : "parts"}`,
    address: () => "address",
    table: () => "table",
    totals: () => "totals",
    image: () => "image",
    qrCode: () => "qrCode",
    spacer: (block) => `spacer:${block.height}`,
    columns: () => "columns",
} satisfies BlockRenderers<"pdf", [string], string>;

describe("isBlockOf", () => {

    it("knows the blocks a target renders", () => {
        assert.equal(isBlockOf({ type: "text", value: "x" }, "pdf"), true);
        assert.equal(isBlockOf({ type: "markdown", body: "x" }, "pdf"), false);
        assert.equal(isBlockOf({ type: "markdown", body: "x" }, "web"), true);
        assert.equal(isBlockOf({ type: "markdown", body: "x" }, "mail"), true);
    });

    it("is false for a block type nobody knows, an object's built-in names included", () => {
        assert.equal(isBlockOf({ type: "barcode" } as unknown as IBlock, "pdf"), false);
        assert.equal(isBlockOf({ type: "constructor" } as unknown as IBlock, "pdf"), false);
    });
});

describe("renderBlock", () => {

    it("hands the block and the arguments to its renderer", () => {
        assert.equal(renderBlock("pdf", pdf, { type: "text", value: "Hallo" }, "> "), "> text:Hallo");
        assert.equal(renderBlock("pdf", pdf, { type: "spacer", height: 8 }, ""), "spacer:8");
    });

    it("throws for an unknown block type instead of dropping it", () => {
        assert.throws(() => renderBlock("pdf", pdf, { type: "barcode" } as unknown as IBlock, ""), /Unknown block type "barcode"/);
        assert.throws(() => renderBlock("pdf", pdf, { type: "toString" } as unknown as IBlock, ""), /Unknown block type "toString"/);
    });

    it("throws for a block the target does not render", () => {
        assert.throws(() => renderBlock("pdf", pdf, { type: "markdown", body: "# x" }, ""), /"markdown" is not available for pdf/);
    });
});
