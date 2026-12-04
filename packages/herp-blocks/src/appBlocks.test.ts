import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Bound, IBlock, IBlockBase } from "./types.js";
import type { IAppBlocks, IBlockTypeDef } from "./props.js";
import { appBlocksIssues, appBlocksOf, documentTypesOf } from "./appBlocks.js";
import { defineDocumentType } from "./documentType.js";
import { blockBase } from "./blockTypes/base.js";
import { blockTypes } from "./blockTypes/index.js";

/**
 * @file Specs of an app's block registration: the document types packed for
 * the way to the core with every block type once, put together again on the
 * other side, and the check of what arrived there as plain JSON.
 */

const APP = "test.herp.app";
const { text, image, columns } = blockTypes;

interface IHeroBlock extends IBlockBase {
    type: "test.herp.app/hero";
    title: Bound;
}

const hero = {
    _hid: "BlockDesignerType.0000000000000000000000a1",
    label: "Hero",
    icon: "panorama",
    props: { ...blockBase, title: { kind: "bound", label: "Title", required: true } },
} as const satisfies IBlockTypeDef<IHeroBlock>;

const print = defineDocumentType()({
    _hid: "BlockDocumentType.000000000000000000000001",
    name: "test.herp.app/print",
    label: "Print",
    description: "A printed page.",
    capabilities: ["stylesheet"],
    blocks: { text, image, columns },
});

const page = defineDocumentType<IBlock | IHeroBlock>()({
    _hid: "BlockDocumentType.000000000000000000000002",
    name: "test.herp.app/page",
    label: "Page",
    capabilities: [],
    blocks: { text, "test.herp.app/hero": hero },
});

/** Plain JSON, as it travels with a registration and comes back from a stored record. */
function json<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

/** A packed registration with one thing changed, as it could arrive from anywhere. */
function arrived(change: (blocks: { types: Record<string, Record<string, unknown>>; documentTypes: Array<Record<string, unknown>> }) => void): unknown {
    const blocks = json(appBlocksOf([print, page])) as unknown as { types: Record<string, Record<string, unknown>>; documentTypes: Array<Record<string, unknown>> };
    change(blocks);
    return blocks;
}

describe("appBlocksOf", () => {

    it("keeps every block type once and lets the document types name them", () => {
        const packed = appBlocksOf([print, page]);
        assert.deepEqual(Object.keys(packed.types).sort(), ["columns", "image", "test.herp.app/hero", "text"]);
        assert.equal(packed.types.text, text);
        assert.deepEqual(packed.documentTypes, [
            { _hid: "BlockDocumentType.000000000000000000000001", name: "test.herp.app/print", label: "Print", description: "A printed page.", capabilities: ["stylesheet"], blocks: ["text", "image", "columns"] },
            { _hid: "BlockDocumentType.000000000000000000000002", name: "test.herp.app/page", label: "Page", capabilities: [], blocks: ["text", "test.herp.app/hero"] },
        ]);
    });

    it("packs plain data that survives the way as JSON", () => {
        const packed = appBlocksOf([print, page]);
        assert.deepEqual(json(packed), packed);
    });

    it("packs an app without document types as an empty registration", () => {
        assert.deepEqual(appBlocksOf([]), { types: {}, documentTypes: [] });
    });

    it("refuses one name for two different blocks", () => {
        const otherHero = { ...hero, _hid: "BlockDesignerType.0000000000000000000000a2" };
        const second = { ...json(page), _hid: "BlockDocumentType.000000000000000000000003", name: "test.herp.app/landing", blocks: { "test.herp.app/hero": otherHero } };
        assert.throws(() => appBlocksOf([page, second]), /"test\.herp\.app\/hero" stands for two different blocks/);
    });

    it("refuses the document types of two apps in one registration", () => {
        const foreign = { ...json(print), name: "other.herp.app/print" };
        assert.throws(() => appBlocksOf([print, foreign]), /belong to one app/);
    });
});

describe("documentTypesOf", () => {

    it("puts the block descriptors back into every document type", () => {
        const back = documentTypesOf(json(appBlocksOf([print, page])));
        assert.deepEqual(back, [json(print), json(page)]);
    });

    it("leaves out a block name that has no descriptor", () => {
        const blocks: IAppBlocks = { types: { text }, documentTypes: [{ _hid: print._hid, name: print.name, label: "Print", capabilities: [], blocks: ["text", "image"] }] };
        assert.deepEqual(Object.keys(documentTypesOf(blocks)[0]?.blocks ?? {}), ["text"]);
    });
});

describe("appBlocksIssues", () => {

    it("takes what an app packed", () => {
        assert.deepEqual(appBlocksIssues(json(appBlocksOf([print, page])), APP), []);
        assert.deepEqual(appBlocksIssues({ types: {}, documentTypes: [] }, APP), []);
    });

    it("refuses what is no registration at all", () => {
        for (const value of [undefined, null, "blocks", [], { types: [] }, { types: {}, documentTypes: {} }]) {
            assert.notDeepEqual(appBlocksIssues(value, APP), [], JSON.stringify(value));
        }
    });

    it("refuses a document type of another app", () => {
        const issues = appBlocksIssues(json(appBlocksOf([print])), "other.herp.app");
        assert.match(issues.join("\n"), /documentTypes\[0\]\.name "test\.herp\.app\/print" does not belong to other\.herp\.app/);
    });

    it("refuses a name or a hid that has not the form", () => {
        assert.match(appBlocksIssues(arrived((b) => { b.documentTypes[0].name = "print"; }), APP).join("\n"), /documentTypes\[0\]\.name "print" is no document type name/);
        assert.match(appBlocksIssues(arrived((b) => { b.documentTypes[0].name = "test.herp.app/../x"; }), APP).join("\n"), /is no document type name/);
        assert.match(appBlocksIssues(arrived((b) => { b.documentTypes[0]._hid = "App.000000000000000000000001"; }), APP).join("\n"), /documentTypes\[0\]\._hid is no document type hid/);
        assert.match(appBlocksIssues(arrived((b) => { b.types.text._hid = "text"; }), APP).join("\n"), /types\.text\._hid is no block type hid/);
    });

    it("refuses an own block outside the app, and an own descriptor under the name of a block of the package", () => {
        const outside = arrived((b) => { b.types["other.herp.app/hero"] = b.types["test.herp.app/hero"]; });
        assert.match(appBlocksIssues(outside, APP).join("\n"), /types\.other\.herp\.app\/hero does not belong to test\.herp\.app/);
        const shadow = arrived((b) => { b.types.text = b.types["test.herp.app/hero"]; });
        assert.match(appBlocksIssues(shadow, APP).join("\n"), /types\.text is a block of herp-blocks/);
        // The name of a member every object has, as an own key the way JSON brings it.
        const builtIn = arrived((b) => { Object.defineProperty(b.types, "constructor", { value: b.types["test.herp.app/hero"], enumerable: true }); });
        assert.match(appBlocksIssues(builtIn, APP).join("\n"), /types\.constructor does not belong to test\.herp\.app/);
    });

    it("refuses a document type that names a block the registration does not describe", () => {
        const issues = appBlocksIssues(arrived((b) => { b.documentTypes[0].blocks = ["text", "qrCode"]; }), APP);
        assert.deepEqual(issues, ['documentTypes[0].blocks names "qrCode", which the registration does not describe']);
    });

    it("refuses a name or a hid used twice", () => {
        const twice = arrived((b) => { b.documentTypes[1].name = b.documentTypes[0].name; });
        assert.match(appBlocksIssues(twice, APP).join("\n"), /documentTypes\[1\]\.name "test\.herp\.app\/print" is used twice/);
        const sameHid = arrived((b) => { b.documentTypes[1]._hid = b.documentTypes[0]._hid; });
        assert.match(appBlocksIssues(sameHid, APP).join("\n"), /documentTypes\[1\]\._hid is used twice/);
        const sameBlockHid = arrived((b) => { b.types["test.herp.app/hero"]._hid = b.types.image._hid; });
        assert.match(appBlocksIssues(sameBlockHid, APP).join("\n"), /_hid is used twice/);
    });

    it("refuses descriptors that are not in shape, with the place of each", () => {
        const cases: Array<[(b: Parameters<Parameters<typeof arrived>[0]>[0]) => void, RegExp]> = [
            [(b) => { b.types.text.label = ""; }, /types\.text\.label is not a text/],
            [(b) => { b.types.text.props = []; }, /types\.text\.props is not a map of properties/],
            [(b) => { (b.types.text.props as Record<string, unknown>).value = { label: "Text" }; }, /types\.text\.props\.value\.kind is not a text/],
            [(b) => { (b.types.text.props as Record<string, unknown>).value = { kind: "inline" }; }, /types\.text\.props\.value\.label is not a text/],
            [(b) => { (b.types.text.props as Record<string, unknown>).value = "inline"; }, /types\.text\.props\.value is not a property/],
            [(b) => { (b.types.text.props as Record<string, Record<string, unknown>>).format.values = ["date"]; }, /types\.text\.props\.format\.values is not a map of labels/],
            [(b) => { (b.types.text.props as Record<string, Record<string, unknown>>).className.requires = 4; }, /types\.text\.props\.className\.requires is not a text/],
            [(b) => { (b.types.columns.props as Record<string, Record<string, unknown>>).columns.props = { width: { kind: "number" } }; }, /types\.columns\.props\.columns\.props\.width\.label is not a text/],
            [(b) => { b.documentTypes[0].label = undefined; }, /documentTypes\[0\]\.label is not a text/],
            [(b) => { b.documentTypes[0].capabilities = "stylesheet"; }, /documentTypes\[0\]\.capabilities is not a list of texts/],
            [(b) => { b.documentTypes[0].blocks = { text: true }; }, /documentTypes\[0\]\.blocks is not a list of block names/],
            [(b) => { b.documentTypes[0] = "print" as unknown as Record<string, unknown>; }, /documentTypes\[0\] is not a document type/],
        ];
        for (const [change, expected] of cases) {
            assert.match(appBlocksIssues(arrived(change), APP).join("\n"), expected);
        }
    });

    it("takes a property kind and keys it does not know, as a newer app may send them to an older core", () => {
        const newer = arrived((b) => {
            (b.types["test.herp.app/hero"].props as Record<string, unknown>).tint = { kind: "color", label: "Tint", palette: ["#fff"] };
            b.types["test.herp.app/hero"].category = "layout";
            b.documentTypes[0].sections = ["header", "footer"];
        });
        assert.deepEqual(appBlocksIssues(newer, APP), []);
    });

    it("refuses a registration that is far too large", () => {
        const many = arrived((b) => {
            for (let index = 0; index < 300; index++) b.documentTypes.push({ ...b.documentTypes[0], _hid: `BlockDocumentType.${String(index).padStart(24, "0")}`, name: `test.herp.app/copy${index}` });
        });
        assert.match(appBlocksIssues(many, APP).join("\n"), /has more than \d+ document types/);
    });
});
