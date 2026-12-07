import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Bound, IBlock, IBlockBase } from "./types.js";
import type { IBlockTypeDef } from "./props.js";
import type { BlockRenderers } from "./documentType.js";
import { defineDocumentType, isBlockOf, renderBlock } from "./documentType.js";
import { blockBase } from "./blockTypes/base.js";
import { blockTypes } from "./blockTypes/index.js";

/**
 * @file Specs of document types: which blocks a document type draws, the
 * dispatch to its renderer map, blocks an app brings itself, and the names and
 * hids a document type may not carry.
 */

const { text, address, table, totals, image, qrCode, spacer, columns, markdown, button } = blockTypes;

/** Draws like the PDF app. */
const print = defineDocumentType()({
    _hid: "BlockDocumentType.000000000000000000000001",
    name: "test.herp.app/print",
    label: "Print",
    capabilities: ["stylesheet"],
    blocks: { text, address, table, totals, image, qrCode, spacer, columns },
});

/** Draws like the e-mail app. */
const letter = defineDocumentType()({
    _hid: "BlockDocumentType.000000000000000000000002",
    name: "test.herp.app/letter",
    label: "Letter",
    capabilities: ["roundImage"],
    blocks: { text, image, markdown, button },
});

const printRenderers = {
    text: (block, prefix: string) => `${prefix}text:${typeof block.value === "string" ? block.value : "parts"}`,
    address: () => "address",
    table: () => "table",
    totals: () => "totals",
    image: () => "image",
    qrCode: () => "qrCode",
    spacer: (block) => `spacer:${block.height}`,
    columns: () => "columns",
} satisfies BlockRenderers<typeof print, [string], string>;

interface IHeroBlock extends IBlockBase {
    type: "test.herp.app/hero";
    title: Bound;
}

const hero = {
    _hid: "BlockDesignerType.000000000000000000000001",
    label: "Hero",
    props: { ...blockBase, title: { kind: "bound", label: "Title", required: true } },
} as const satisfies IBlockTypeDef<IHeroBlock>;

/** An app's document type: a block of the package next to its own. */
const page = defineDocumentType<IBlock | IHeroBlock>()({
    _hid: "BlockDocumentType.000000000000000000000003",
    name: "test.herp.app/page",
    label: "Page",
    capabilities: [],
    blocks: { text, "test.herp.app/hero": hero },
});

const pageRenderers = {
    text: () => "text",
    "test.herp.app/hero": (block) => `hero:${block.title}`,
} satisfies BlockRenderers<typeof page, [], string>;

const HID = "BlockDocumentType.000000000000000000000009";

/** A definition the compiler would refuse, as it could reach the function from plain JS. */
const unchecked = (definition: unknown): never => definition as never;

describe("defineDocumentType", () => {

    it("returns the definition as it was written", () => {
        assert.equal(print.name, "test.herp.app/print");
        assert.deepEqual(print.capabilities, ["stylesheet"]);
        assert.deepEqual(Object.keys(print.blocks), ["text", "address", "table", "totals", "image", "qrCode", "spacer", "columns"]);
        assert.equal(page.blocks["test.herp.app/hero"], hero);
    });

    it("takes the name of an app with dots and of one without", () => {
        assert.equal(defineDocumentType()({ _hid: HID, name: "webdav/listing", label: "Listing", capabilities: [], blocks: { text } }).name, "webdav/listing");
        assert.equal(defineDocumentType()({ _hid: HID, name: "calculator.his-print-service.de/offer", label: "Offer", capabilities: [], blocks: { text } }).name, "calculator.his-print-service.de/offer");
    });

    it("refuses a name that is not <app name>/<name>", () => {
        for (const name of ["print", "test.herp.app/", "/print", "test.herp.app/print/a4", "test.herp.app/pr int", "test herp/print", "test.herp.app/print.a4"]) {
            assert.throws(
                () => defineDocumentType()(unchecked({ _hid: HID, name, label: "Print", capabilities: [], blocks: { text } })),
                /is no document type name/,
                name,
            );
        }
    });

    it("refuses a hid that is no document type hid", () => {
        for (const hid of ["BlockDesignerType.000000000000000000000001", "BlockDocumentType.xyz", "", undefined]) {
            assert.throws(
                () => defineDocumentType()(unchecked({ _hid: hid, name: "test.herp.app/print", label: "Print", capabilities: [], blocks: { text } })),
                /is no document type hid/,
                String(hid),
            );
        }
    });

    it("refuses an own block outside the document type's app", () => {
        assert.throws(
            () => defineDocumentType()(unchecked({ _hid: HID, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { "other.herp.app/hero": hero } })),
            /Block type "other\.herp\.app\/hero" does not belong to test\.herp\.app/,
        );
        assert.throws(
            () => defineDocumentType()(unchecked({ _hid: HID, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { hero } })),
            /Block type "hero" does not belong to test\.herp\.app/,
        );
    });

    it("refuses an own descriptor under the name of a block of the package", () => {
        assert.throws(
            () => defineDocumentType()(unchecked({ _hid: HID, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { text: hero } })),
            /Block type "text" is a block of herp-blocks/,
        );
        assert.throws(
            () => defineDocumentType()(unchecked({ _hid: HID, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { constructor: hero } })),
            /Block type "constructor" does not belong to test\.herp\.app/,
        );
    });
});

describe("isBlockOf", () => {

    it("knows the blocks a document type draws", () => {
        assert.equal(isBlockOf({ type: "text", value: "x" }, print), true);
        assert.equal(isBlockOf({ type: "markdown", body: "x" }, print), false);
        assert.equal(isBlockOf({ type: "markdown", body: "x" }, letter), true);
        assert.equal(isBlockOf({ type: "test.herp.app/hero" }, page), true);
        assert.equal(isBlockOf({ type: "test.herp.app/hero" }, print), false);
    });

    it("is false for a block type nobody knows, an object's built-in names included", () => {
        assert.equal(isBlockOf({ type: "barcode" }, print), false);
        assert.equal(isBlockOf({ type: "constructor" }, print), false);
    });
});

describe("renderBlock", () => {

    it("hands the block and the arguments to its renderer", () => {
        assert.equal(renderBlock(print, printRenderers, { type: "text", value: "Hallo" }, "> "), "> text:Hallo");
        assert.equal(renderBlock(print, printRenderers, { type: "spacer", height: 8 }, ""), "spacer:8");
    });

    it("hands an app's own block to its renderer", () => {
        const block: IHeroBlock = { type: "test.herp.app/hero", title: "Willkommen" };
        assert.equal(renderBlock(page, pageRenderers, block), "hero:Willkommen");
    });

    it("throws for an unknown block type instead of dropping it", () => {
        assert.throws(() => renderBlock(print, printRenderers, { type: "barcode" } as unknown as IBlock, ""), /Unknown block type "barcode"/);
        assert.throws(() => renderBlock(print, printRenderers, { type: "toString" } as unknown as IBlock, ""), /Unknown block type "toString"/);
        assert.throws(() => renderBlock(print, printRenderers, { type: "test.herp.app/hero" }, ""), /Unknown block type "test\.herp\.app\/hero"/);
    });

    it("throws for a block the document type does not draw", () => {
        assert.throws(() => renderBlock(print, printRenderers, { type: "markdown", body: "# x" }, ""), /"markdown" is not available for test\.herp\.app\/print/);
    });
});
