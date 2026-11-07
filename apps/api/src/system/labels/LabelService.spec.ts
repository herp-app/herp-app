import { jest } from "@jest/globals";
import _ from "lodash";
import type { IField } from "../fields/Field.js";
import type { IValues } from "../fields/BaseCollection.js";
import BaseCollection from "../fields/BaseCollection.js";
import FieldString from "../fields/fields/FieldString.js";
import Resolver from "../resolver/Resolver.js";
import Schema from "../schemas/Schema.js";
import LabelService, { type LabelProjection } from "./LabelService.js";

/**
 * @file LabelService labels a document by its schema's reference label template, falling back to
 * the title/label/name heuristic, on single outputs and on lists matched by hid; a template that
 * walks a reference is resolved against what the reader's projection leaves of the populated
 * document. A list labels each document as its single read does, whatever the size of the list:
 * labels take no share of the populate budgets.
 */

// A real schema carries the `_hid` field the list matching relies on.
class SchemaTest extends Schema {}

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const field = (name: string) => new FieldString({ type: "field", name, bundle: BUNDLE, fieldType: "string", label: name });
/** The projection of a reader who may read everything: the templates below walk no reference. */
const unmasked: LabelProjection = (values) => values;

describe("LabelService", () => {
    it("labels by the schema's declared template", async () => {
        const schema = new SchemaTest("Test")
            .setField("number", field("number"))
            .setField("name", field("name"))
            .setReferenceLabel("{{context(referencedContent:./number)}} {{context(referencedContent:./name)}}");
        const collection = schema.build({ number: "A-1", name: "Alu" });

        const output = await LabelService.getInstance().attach<{ _hid: string; number: string; name: string; _label?: string }>({ _hid: "Test.000000000000000000000001", number: "A-1", name: "Alu" }, collection, unmasked);
        expect(output?._label).toBe("A-1 Alu");
    });

    it("labels a schema with a label field by that field unless it declares a template", async () => {
        const schema = new SchemaTest("Test").setField("label", field("label"));
        expect(schema.getReferenceLabel()).toBe("{{context(referencedContent:./label)}}");
        expect(await LabelService.getInstance().labelOf(schema.build({ label: "Customers" }), unmasked)).toBe("Customers");
    });

    it("ignores plain-text templates and labels schemas without a template by the default fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setReferenceLabel("static");
        expect(schema.getReferenceLabel()).toBeUndefined();
        const values = { _hid: "Test.000000000000000000000001", name: "x" };
        expect(await LabelService.getInstance().attach(values, schema.build({ name: "x" }), unmasked)).toBe(values);
        expect(values).toHaveProperty("_label", "x");
    });

    it("prefers title over name without a template, and skips empty fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setField("title", field("title"));
        expect(await LabelService.getInstance().labelOf(schema.build({ name: "his", title: "HIS Print" }), unmasked)).toBe("HIS Print");
        expect(await LabelService.getInstance().labelOf(schema.build({ name: "his", title: "x" }), unmasked, { name: "his", title: "" })).toBe("his");
    });

    it("falls back to the default fields when the template resolves to nothing", async () => {
        const schema = new SchemaTest("Test")
            .setField("number", field("number"))
            .setField("name", field("name"))
            .setReferenceLabel("{{context(referencedContent:./number)}}");
        expect(await LabelService.getInstance().labelOf(schema.build({ number: "A-1", name: "Alu" }), unmasked, { number: "", name: "Alu" })).toBe("Alu");
    });

    it("labels the permission-filtered output, not hidden fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setField("title", field("title"));
        const collection = schema.build({ name: "visible", title: "secret" });
        const output: { _hid: string; name: string; _label?: string } = { _hid: "Test.000000000000000000000001", name: "visible" };
        await LabelService.getInstance().attach(output, collection, unmasked);
        expect(output._label).toBe("visible");
    });

    it("attaches default labels to lists of schemas without a template", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name"));
        const a = schema.build({ _hid: "Test.000000000000000000000001", name: "A" });
        const b = schema.build({ _hid: "Test.000000000000000000000002", name: "B" });
        const outputs: Array<{ _hid: string; name: string; _label?: string }> = [
            { _hid: "Test.000000000000000000000002", name: "B" },
            { _hid: "Test.000000000000000000000001", name: "A" },
        ];
        await LabelService.getInstance().attachAll(outputs, [a, b], unmasked);
        expect(outputs.map((output) => output._label)).toEqual(["B", "A"]);
    });

    it("matches list outputs to their collections by hid", async () => {
        const schema = new SchemaTest("Test").setField("label", field("label"));
        const a = schema.build({ _hid: "Test.000000000000000000000001", label: "A" });
        const b = schema.build({ _hid: "Test.000000000000000000000002", label: "B" });
        const outputs = [{ _hid: "Test.000000000000000000000002", label: "B" }, { _hid: "Test.000000000000000000000001", label: "A" }];
        await LabelService.getInstance().attachAll(outputs, [a, b], unmasked);
        expect(outputs.map((o) => (o as { _label?: string })._label)).toEqual(["B", "A"]);
    });

    describe("a template that walks a reference", () => {
        const SECRET = "Content__label__secret.6ae9cd40e1b4e298bfcb13ec";
        const HOLDER = "Content__label__holder.6ae9cd408e3eabb0def59282";
        const definition = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
            type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra,
        });
        const secretSchema = new Schema("Content__label__secret").load({ title: definition("title", "string") });
        const holderSchema = new Schema("Content__label__holder").load({
            title: definition("title", "string"),
            ref: definition("ref", "reference", { reference: { type: "Content__label__secret" } }),
        }).setReferenceLabel("{{context(referencedContent:/ref.title)}}");
        const holder = (): BaseCollection => new BaseCollection({ _hid: HOLDER, title: "Holder", ref: SECRET }, holderSchema);

        beforeEach(() => {
            const secret = new BaseCollection({ _hid: SECRET, title: "TOP-SECRET-VALUE" }, secretSchema);
            jest.spyOn(Resolver, "resolve").mockImplementation((async () => secret) as unknown as typeof Resolver.resolve);
        });
        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("resolves it against what the reader's projection leaves of the populated record", async () => {
            const projected: Array<IValues> = [];
            const withoutRef: LabelProjection = (values) => {
                projected.push(values);
                return _.omit(values, "ref");
            };
            const output: IValues = { _hid: HOLDER, title: "Holder", ref: SECRET };

            await LabelService.getInstance().attach(output, holder(), withoutRef);

            expect(projected).toEqual([expect.objectContaining({ ref: expect.objectContaining({ _hid: SECRET, title: "TOP-SECRET-VALUE" }) })]);
            // The path through the record the projection dropped resolves to nothing: the label falls back.
            expect(output._label).toBe("Holder");
        });

        it("labels by the walked record where the projection leaves it, on a single output and a list", async () => {
            const keepAll: LabelProjection = (values) => values;
            const single: IValues = { _hid: HOLDER, title: "Holder", ref: SECRET };
            const listed: Array<IValues> = [{ _hid: HOLDER, title: "Holder", ref: SECRET }];

            await LabelService.getInstance().attach(single, holder(), keepAll);
            await LabelService.getInstance().attachAll(listed, [holder()], keepAll);

            expect([single._label, listed[0]._label]).toEqual(["TOP-SECRET-VALUE", "TOP-SECRET-VALUE"]);
        });
    });

    describe("a template that walks a record named twice", () => {
        const NODE = "Content__label__node";
        const definition = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
            type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra,
        });
        const reference = (name: string): IField => definition(name, "reference", { reference: { type: NODE } });
        // The template reads the unit's title through `left` and through `right`, both naming the article.
        const schema = new Schema(NODE).load({
            title: definition("title", "string"),
            text: definition("text", "string"),
            left: reference("left"),
            right: reference("right"),
            next: reference("next"),
        }).setReferenceLabel("{{context(referencedContent:/left.next.title)}} {{context(referencedContent:/right.next.title)}}");
        const UNIT = `${NODE}.6aeb9c1b2f1e0a4d5c3b2a01`;
        const ARTICLE = `${NODE}.6aeb9c1b2f1e0a4d5c3b2a02`;
        const rows = Array.from({ length: 10 }, (_unused, index) => `${NODE}.6aeb9c1b2f1e0a4d5c3b2b${index.toString(16).padStart(2, "0")}`);

        beforeEach(() => {
            // The unit's text is about 300 KB: more than a tenth of the populate budgets, so a share would cut the second walk.
            const records = new Map<string, BaseCollection>([
                [UNIT, new BaseCollection({ _hid: UNIT, title: "Hour", text: "n".repeat(300_000) }, schema)],
                [ARTICLE, new BaseCollection({ _hid: ARTICLE, title: "Article", next: UNIT }, schema)],
            ]);
            jest.spyOn(Resolver, "resolve").mockImplementation((async (_type: string, hid: string) => {
                const found = records.get(String(hid));
                if (!found) {
                    throw new Error(`no record ${hid}`);
                }
                return found;
            }) as unknown as typeof Resolver.resolve);
        });
        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("labels every row of a list as its single read does, whatever the size of the list", async () => {
            const collections = rows.map((hid) => new BaseCollection({ _hid: hid, title: "row", left: ARTICLE, right: ARTICLE }, schema));
            const single = await LabelService.getInstance().labelOf(collections[0], unmasked);
            const outputs: Array<IValues> = rows.map((hid) => ({ _hid: hid, title: "row" }));

            await LabelService.getInstance().attachAll(outputs, collections, unmasked);

            expect(single).toBe("Hour Hour");
            expect(outputs.map((output) => output._label)).toEqual(rows.map(() => single));
        });
    });
});
