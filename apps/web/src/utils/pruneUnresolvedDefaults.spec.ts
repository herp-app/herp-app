import type { IField, IFieldExpressions, ISchema, IValues } from "herp-types";
import { fieldTypeOf, toHid } from "herp-types";
import pruneUnresolvedDefaults from "./pruneUnresolvedDefaults";

/**
 * @file Locks the default-prune contract: an unresolved `{{…}}` expression default
 * is NO default — except for `expressions.mode === 'store'` fields, whose raw
 * template IS the value. Mirror of the backend rule in `Schema.build`. A default
 * that resolved to an empty text ('') is no default either, whatever the mode —
 * the rule the shared generateFieldState and defaultValuesFromSchema seed by.
 */

const TEMPLATE = "{{context(currentTenant:/currentTenant)}}";

interface IFieldStub {
    fieldType: string;
    expressions?: IFieldExpressions;
    fields?: ISchema;
    items?: IField;
}

const makeField = (stub: IFieldStub): IField => ({
    _hid: toHid(fieldTypeOf(stub.fieldType), "000000000000000000000000"),
    type: "field",
    bundle: "Bundle.000000000000000000000000",
    name: "stub",
    label: "Stub",
    ...stub,
} as unknown as IField);

const stringField = (expressions?: IFieldExpressions): IField =>
    makeField({ fieldType: "string", expressions });

const values = (data: Record<string, unknown>): IValues =>
    ({ _hid: "", ...data } as IValues);

describe("pruneUnresolvedDefaults", () => {
    it("prunes an unresolved top-level template (no expressions config ⇒ resolution-eligible)", () => {
        const schema: ISchema = { title: stringField() };
        const out = pruneUnresolvedDefaults(values({ title: TEMPLATE }), schema);
        expect(out).toEqual({ _hid: "" });
    });

    it("prunes an unresolved top-level template of a resolve-mode field", () => {
        const schema: ISchema = {
            title: stringField({ mode: "resolve", allowed: ["context"] }),
        };
        const out = pruneUnresolvedDefaults(values({ title: TEMPLATE }), schema);
        expect(out).toEqual({ _hid: "" });
    });

    it("keeps a store-mode field's raw template — the template IS the value", () => {
        const schema: ISchema = {
            message: stringField({ mode: "store", allowed: ["context"] }),
            title: stringField(),
        };
        const out = pruneUnresolvedDefaults(
            values({ message: TEMPLATE, title: TEMPLATE }),
            schema,
        );
        expect(out).toEqual({ _hid: "", message: TEMPLATE });
    });

    it("prunes an unresolved template nested in a document default and drops the emptied document", () => {
        const schema: ISchema = {
            address: makeField({
                fieldType: "document",
                fields: {
                    city: stringField(),
                    owner: stringField(),
                },
            }),
        };
        const out = pruneUnresolvedDefaults(
            values({ address: { _hid: "", city: "Berlin", owner: TEMPLATE } }),
            schema,
        );
        expect(out).toEqual({ _hid: "", address: { _hid: "", city: "Berlin" } });

        const emptied = pruneUnresolvedDefaults(
            values({ address: { _hid: "", owner: TEMPLATE } }),
            schema,
        );
        expect(emptied).toEqual({ _hid: "" });
    });

    it("keeps a store-mode subfield's template inside a document default", () => {
        const schema: ISchema = {
            note: makeField({
                fieldType: "document",
                fields: {
                    body: stringField({ mode: "store", allowed: ["context"] }),
                },
            }),
        };
        const out = pruneUnresolvedDefaults(
            values({ note: { _hid: "", body: TEMPLATE } }),
            schema,
        );
        expect(out).toEqual({ _hid: "", note: { _hid: "", body: TEMPLATE } });
    });

    it("filters unresolved entries out of a list default and drops an all-unresolved list", () => {
        const schema: ISchema = {
            tenants: makeField({
                fieldType: "multiple",
                items: makeField({ fieldType: "reference" }),
            }),
        };
        const partly = pruneUnresolvedDefaults(
            values({ tenants: [TEMPLATE, "Content__system__tenants.abc", null] }),
            schema,
        );
        expect(partly).toEqual({ _hid: "", tenants: ["Content__system__tenants.abc"] });

        const all = pruneUnresolvedDefaults(values({ tenants: [TEMPLATE] }), schema);
        expect(all).toEqual({ _hid: "" });
    });

    it("shields every entry of a store-mode multiple's list default", () => {
        const schema: ISchema = {
            templates: makeField({
                fieldType: "multiple",
                expressions: { mode: "store", allowed: ["context"] },
                items: makeField({ fieldType: "string" }),
            }),
        };
        const out = pruneUnresolvedDefaults(values({ templates: [TEMPLATE] }), schema);
        expect(out).toEqual({ _hid: "", templates: [TEMPLATE] });
    });

    it("prunes templates inside document entries of a list default", () => {
        const schema: ISchema = {
            rows: makeField({
                fieldType: "multiple",
                items: makeField({
                    fieldType: "document",
                    fields: { who: stringField(), what: stringField() },
                }),
            }),
        };
        const out = pruneUnresolvedDefaults(
            values({
                rows: [
                    { _hid: "", who: TEMPLATE, what: "task" },
                    { _hid: "", who: TEMPLATE },
                ],
            }),
            schema,
        );
        expect(out).toEqual({ _hid: "", rows: [{ _hid: "", what: "task" }] });
    });

    it("leaves resolved values untouched", () => {
        const schema: ISchema = {
            name: stringField(),
            count: makeField({ fieldType: "number" }),
            done: makeField({ fieldType: "boolean" }),
            tags: makeField({ fieldType: "multiple", items: stringField() }),
        };
        const input = values({ name: "Ada", count: 3, done: false, tags: ["a", "b"] });
        const out = pruneUnresolvedDefaults(input, schema);
        expect(out).toEqual({ _hid: "", name: "Ada", count: 3, done: false, tags: ["a", "b"] });
    });

    it("keeps a value whose field is missing from the schema, unless it is absent", () => {
        const out = pruneUnresolvedDefaults(
            values({ stray: "kept", gone: null, away: undefined }),
            {},
        );
        expect(out).toEqual({ _hid: "", stray: "kept" });
    });

    it("drops absent (undefined/null) defaults regardless of mode", () => {
        const schema: ISchema = {
            a: stringField({ mode: "store", allowed: ["context"] }),
            b: stringField(),
        };
        const out = pruneUnresolvedDefaults(values({ a: null, b: undefined }), schema);
        expect(out).toEqual({ _hid: "" });
    });

    it("drops a default that resolved to an empty text (''), at any depth and in any mode", () => {
        const schema: ISchema = {
            phone: stringField({ mode: "resolve", allowed: ["context"] }),
            message: stringField({ mode: "store", allowed: ["context"] }),
            title: stringField(),
            tags: makeField({ fieldType: "multiple", items: stringField() }),
            address: makeField({ fieldType: "document", fields: { city: stringField(), owner: stringField() } }),
        };
        const out = pruneUnresolvedDefaults(
            values({ phone: "", message: "", title: "Ada", tags: ["", "a"], address: { _hid: "", city: "", owner: "" } }),
            schema,
        );
        expect(out).toEqual({ _hid: "", title: "Ada", tags: ["a"] });
    });

    it("returns only the _hid for empty inputs and preserves an incoming _hid", () => {
        expect(pruneUnresolvedDefaults({ _hid: "" }, {})).toEqual({ _hid: "" });
        expect(pruneUnresolvedDefaults({ _hid: "Content__x.1" }, {})).toEqual({ _hid: "Content__x.1" });
    });
});
