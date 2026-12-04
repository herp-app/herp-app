import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Bound, IBlock, IBlockBase } from "./types.js";
import type { IBlockTypeDef } from "./props.js";
import { defineDocumentType } from "./documentType.js";
import { blockBase } from "./blockTypes/base.js";
import { blockTypes } from "./blockTypes/index.js";
import { validateBlocks } from "./validate.js";

/**
 * @file Specs of validateBlocks: an offer-like document passes clean, and
 * each kind of mistake is reported with its path — as an error when the block
 * cannot render as meant, as a warning when something is only ignored.
 */

const offer: IBlock[] = [
    { type: "spacer", height: 12 },
    { type: "address", lines: ["{{context(record:/name;)}}", [{ text: "{{context(record:/zip;)}}" }, { text: " " }, { text: "{{context(record:/city;)}}" }]] },
    { type: "text", style: "meta", className: "meta-line", value: [{ text: "Angebot vom: " }, { text: "{{context(record:/date;)}}", format: "date" }] },
    { type: "text", slot: "intro", value: "" },
    {
        type: "table",
        repeat: "{{context(totals:/positions;)}}",
        rowClass: "{{context(item:/type;)}}",
        columns: [
            { label: "Artikel", width: 6, cell: [
                { text: "{{context(item:/type;)}}", labels: { alternate: "Alternativposition", primary: "" }, italic: true },
                { text: "{{context(item:/variant/title;)}}", fallback: ["{{context(item:/product/title;)}}"], bold: true, slot: "title" },
                { image: "{{context(item:/image;)}}", fallback: ["{{context(item:/product/image;)}}"], width: 35 },
            ] },
            { label: "Gesamt", width: 1.6, align: "right", cell: [{ text: "{{context(item:/total;)}}", format: "currency" }] },
        ],
    },
    { type: "totals", rows: [
        { label: "Summe", value: "{{context(record:/net;)}}", format: "currency" },
        { repeat: "{{context(record:/taxes;)}}", label: [{ text: "MwSt. " }, { text: "{{context(item:/rate;)}}", format: "percent" }], value: "{{context(item:/tax;)}}", format: "currency" },
        { label: "Gesamt", value: "{{context(record:/gross;)}}", format: "currency", strong: true },
    ] },
    { type: "columns", className: "terms", columns: [
        { blocks: [{ type: "text", style: "label", value: "Gültig bis:" }, { type: "text", value: "{{context(record:/validUntil;)}}", format: "dateLong" }] },
        { width: 2, blocks: [{ type: "image", asset: "{{context(currentUser:/avatar;)}}", width: 20, preview: true }] },
    ] },
];

const styles = { meta: {}, label: {} };

const { text, address, table, totals, image, qrCode, spacer, columns, markdown, button } = blockTypes;

/** Draws like the PDF app: a stylesheet, no round images, no markdown and no button. */
const print = defineDocumentType()({
    _hid: "BlockDocumentType.000000000000000000000001",
    name: "test.herp.app/print",
    label: "Print",
    capabilities: ["stylesheet"],
    blocks: { text, address, table, totals, image, qrCode, spacer, columns },
});

/** Draws like the e-mail app: round images, no stylesheet, no QR code. */
const letter = defineDocumentType()({
    _hid: "BlockDocumentType.000000000000000000000002",
    name: "test.herp.app/letter",
    label: "Letter",
    capabilities: ["roundImage"],
    blocks: { text, address, table, totals, image, spacer, columns, button, markdown },
});

interface IHeroBlock extends IBlockBase {
    type: "test.herp.app/hero";
    title: Bound;
}

const hero = {
    _hid: "BlockDesignerType.000000000000000000000001",
    label: "Hero",
    props: { ...blockBase, title: { kind: "bound", label: "Title", required: true } },
} as const satisfies IBlockTypeDef<IHeroBlock>;

/** An app's document type with a block of its own, and no capability at all. */
const page = defineDocumentType<IBlock | IHeroBlock>()({
    _hid: "BlockDocumentType.000000000000000000000003",
    name: "test.herp.app/page",
    label: "Page",
    capabilities: [],
    blocks: { text, columns, "test.herp.app/hero": hero },
});

/** A list as stored JSON may hold it — whatever its shape. */
const raw = (value: unknown): unknown => value;

describe("validateBlocks", () => {

    it("passes an offer-like document clean", () => {
        assert.deepEqual(validateBlocks(offer, { documentType: print, styles }), []);
    });

    it("reports a block type nobody knows, nested ones by their path", () => {
        const issues = validateBlocks(raw([{ type: "columns", columns: [{ blocks: [{ type: "barcode" }] }] }]));
        assert.deepEqual(issues.map((issue) => [issue.code, issue.path]), [["unknownType", "blocks[0].columns[0].blocks[0]"]]);
    });

    it("knows no block type by an object's built-in names", () => {
        for (const type of ["constructor", "toString", "__proto__"]) {
            const blocks = JSON.parse(`[{ "type": "${type}" }]`);
            assert.deepEqual(validateBlocks(blocks, { documentType: print }).map((issue) => issue.code), ["unknownType"]);
            assert.deepEqual(validateBlocks(blocks).map((issue) => issue.code), ["unknownType"]);
        }
    });

    it("refuses a block the document type does not draw", () => {
        const [issue] = validateBlocks([{ type: "markdown", body: "# Hallo" }], { documentType: print });
        assert.deepEqual([issue?.severity, issue?.code, issue?.path], ["error", "notInDocumentType", "blocks[0]"]);
        assert.equal(issue?.message, 'is a "markdown" block, which test.herp.app/print does not render');
        assert.deepEqual(validateBlocks([{ type: "markdown", body: "# Hallo" }], { documentType: letter }), []);
    });

    it("reports what is required but missing", () => {
        const issues = validateBlocks(raw([{ type: "spacer" }, { type: "table", columns: [{ cell: [] }] }]));
        assert.deepEqual(issues.map((issue) => issue.path), ["blocks[0].height", "blocks[1].repeat"]);
        assert.ok(issues.every((issue) => issue.severity === "error" && issue.code === "missing"));
    });

    it("reports values in the wrong shape", () => {
        const issues = validateBlocks(raw([
            { type: "text", value: 42 },
            { type: "spacer", height: -1 },
            { type: "table", repeat: "{{context(record:/rows;)}}", columns: [{ align: "middle", cell: [] }] },
            { type: "text", value: [{ text: "x", format: "money" }] },
            { type: "image", asset: "x", fallback: [1] },
        ]));
        assert.deepEqual(issues.map((issue) => [issue.code, issue.path]), [
            ["invalid", "blocks[0].value"],
            ["invalid", "blocks[1].height"],
            ["invalid", "blocks[2].columns[0].align"],
            ["invalid", "blocks[3].value[0].format"],
            ["invalid", "blocks[4].fallback"],
        ]);
    });

    it("reports a repeat that is no expression — it can never yield rows", () => {
        const issues = validateBlocks(raw([
            { type: "table", repeat: "positions", columns: [] },
            { type: "totals", rows: [{ repeat: "", label: "MwSt.", value: "{{context(item:/tax;)}}" }] },
        ]));
        assert.deepEqual(issues.map((issue) => [issue.code, issue.path]), [["invalid", "blocks[0].repeat"], ["invalid", "blocks[1].rows[0].repeat"]]);
    });

    it("tells cell parts apart by their marker, as the renderer does", () => {
        const cell = (part: unknown) => raw([{ type: "table", repeat: "{{context(record:/rows;)}}", columns: [{ cell: [part] }] }]);
        assert.deepEqual(validateBlocks(cell({ image: "x", width: 10 })), []);
        assert.match(validateBlocks(cell({ bold: true }))[0]?.message ?? "", /is none of text, image/);
        assert.match(validateBlocks(cell({ text: "x", image: "y" }))[0]?.message ?? "", /more than one/);
    });

    it("warns about keys no property knows, in inline parts too", () => {
        const [issue] = validateBlocks(raw([{ type: "spacer", height: 4, colour: "red" }]));
        assert.deepEqual([issue?.severity, issue?.code, issue?.path], ["warning", "unknownKey", "blocks[0].colour"]);
        const parts = validateBlocks(raw([{ type: "address", lines: [[{ text: "x", bold: true, fromat: "date" }]] }]));
        assert.deepEqual(parts.map((part) => part.path), ["blocks[0].lines[0][0].bold", "blocks[0].lines[0][0].fromat"]);
    });

    it("warns about a style the document does not define, only when its styles are given", () => {
        const blocks: IBlock[] = [{ type: "text", style: "headline", value: "x" }];
        assert.equal(validateBlocks(blocks, { styles })[0]?.code, "unknownStyle");
        assert.deepEqual(validateBlocks(blocks), []);
    });

    it("warns about what a renderer without a stylesheet cannot read", () => {
        const issues = validateBlocks(raw([
            { type: "text", value: "x", className: "small" },
            { type: "table", repeat: "{{context(record:/rows;)}}", rowClass: "{{context(item:/type;)}}", columns: [{ cell: [{ text: "x", className: "net" }] }] },
            { type: "markdown", body: "# x" },
            { type: "markdown", body: "x", className: "intro" },
            { type: "image", asset: "x", round: true },
        ]), { documentType: letter });
        assert.deepEqual(issues.map((issue) => [issue.severity, issue.code, issue.path]), [
            ["warning", "ignored", "blocks[0].className"],
            ["warning", "ignored", "blocks[1].columns[0].cell[0].className"],
            ["warning", "ignored", "blocks[1].rowClass"],
            ["warning", "ignored", "blocks[3].className"],
        ]);
        assert.equal(issues[0]?.message, "is not read by test.herp.app/letter");
        assert.deepEqual(validateBlocks([{ type: "markdown", body: "{{context(reply:/text;)}}" }], { documentType: letter }), []);
        assert.equal(validateBlocks([{ type: "button", label: "Ansehen", href: "https://example.org" }], { documentType: print })[0]?.code, "notInDocumentType");
    });

    it("warns about a round image where the renderer draws none", () => {
        const blocks = raw([{ type: "image", asset: "x", round: true, className: "logo" }]);
        const [issue] = validateBlocks(blocks, { documentType: print });
        assert.deepEqual([issue?.severity, issue?.code, issue?.path, issue?.message], ["warning", "ignored", "blocks[0].round", "is not read by test.herp.app/print"]);
    });

    it("asks for no capability without a document type", () => {
        assert.deepEqual(validateBlocks(raw([{ type: "image", asset: "x", round: true, className: "logo" }])), []);
    });

    it("checks an app's own block like a block of the package, nested ones too", () => {
        const blocks = raw([
            { type: "test.herp.app/hero", title: "Willkommen", className: "wide" },
            { type: "columns", columns: [{ blocks: [{ type: "test.herp.app/hero" }, { type: "test.herp.app/hero", title: 4, colour: "red" }] }] },
        ]);
        assert.deepEqual(validateBlocks(blocks, { documentType: page }).map((issue) => [issue.code, issue.path]), [
            ["ignored", "blocks[0].className"],
            ["missing", "blocks[1].columns[0].blocks[0].title"],
            ["invalid", "blocks[1].columns[0].blocks[1].title"],
            ["unknownKey", "blocks[1].columns[0].blocks[1].colour"],
        ]);
    });

    it("knows an app's block only in the document type that lists it", () => {
        const blocks = raw([{ type: "test.herp.app/hero", title: "Willkommen" }]);
        assert.deepEqual(validateBlocks(blocks, { documentType: print }).map((issue) => issue.code), ["unknownType"]);
        assert.deepEqual(validateBlocks(blocks).map((issue) => issue.code), ["unknownType"]);
    });

    it("reports a document whose blocks are no list", () => {
        assert.equal(validateBlocks(raw({ type: "text" }))[0]?.code, "invalid");
    });
});
