import { describe, it, expect } from "vitest";
import type { IField, ISchema } from "herp-types";
import {
    ENTITY_SYSTEM_FIELDS,
    addFieldOptions,
    composeContent,
    contentAsRecord,
    editableEntityFields,
    schemaSubsetForKeys,
    staticBindingName,
    toOptionalFields,
    unmappedContentKeys,
} from "./WorkflowEntityContentWidget";

// ── Fixtures ───────────────────────────────────────────────────────────────

function createField(name: string, overrides: Partial<IField> = {}): IField {
    return {
        _hid: `Field.${name}`,
        type: "field",
        bundle: "Bundle.000000000000000000000001",
        fieldType: "string",
        name,
        label: name.charAt(0).toUpperCase() + name.slice(1),
        ...overrides,
    };
}

function createEntityFields(): ISchema {
    return {
        title: createField("title"),
        amount: createField("amount", { fieldType: "number", optional: true }),
        customer: createField("customer", { fieldType: "reference", label: "" }),
        createdBy: createField("createdBy"),
        createdAt: createField("createdAt"),
        updatedBy: createField("updatedBy"),
        updatedAt: createField("updatedAt"),
        deleted: createField("deleted", { fieldType: "boolean" }),
    };
}

// ── staticBindingName (expression detection) ───────────────────────────────

describe("staticBindingName", () => {
    it("returns plain names", () => {
        expect(staticBindingName("sales")).toBe("sales");
    });

    it("rejects missing / empty / non-string values", () => {
        expect(staticBindingName(undefined)).toBeUndefined();
        expect(staticBindingName(null)).toBeUndefined();
        expect(staticBindingName("")).toBeUndefined();
        expect(staticBindingName(42)).toBeUndefined();
    });

    it("rejects expression bindings — they only resolve at runtime", () => {
        expect(staticBindingName("{{context(bundle)}}")).toBeUndefined();
        expect(staticBindingName("sales{{context(x)}}")).toBeUndefined();
    });
});

// ── contentAsRecord ────────────────────────────────────────────────────────

describe("contentAsRecord", () => {
    it("treats unset values as an empty record", () => {
        expect(contentAsRecord(undefined)).toEqual({});
        expect(contentAsRecord(null)).toEqual({});
    });

    it("passes plain objects through", () => {
        const content = { title: "x" };
        expect(contentAsRecord(content)).toBe(content);
    });

    it("returns undefined for non-object values (whole-value expression strings, arrays)", () => {
        expect(contentAsRecord("{{context(record)}}")).toBeUndefined();
        expect(contentAsRecord([1, 2])).toBeUndefined();
        expect(contentAsRecord(7)).toBeUndefined();
    });
});

// ── system-field exclusion ─────────────────────────────────────────────────

describe("editableEntityFields", () => {
    it("excludes exactly the auto-merged system fields", () => {
        const editable = editableEntityFields(createEntityFields());
        expect(Object.keys(editable)).toEqual(["title", "amount", "customer"]);
        for (const name of ENTITY_SYSTEM_FIELDS) {
            expect(editable[name]).toBeUndefined();
        }
    });

    it("returns an empty schema for undefined fields", () => {
        expect(editableEntityFields(undefined)).toEqual({});
    });
});

// ── partial transform ──────────────────────────────────────────────────────

describe("toOptionalFields", () => {
    it("marks every field optional", () => {
        const optional = toOptionalFields(editableEntityFields(createEntityFields()));
        for (const field of Object.values(optional)) {
            expect(field.optional).toBe(true);
        }
    });

    it("does not mutate the input schema", () => {
        const fields = createEntityFields();
        toOptionalFields(fields);
        expect(fields.title.optional).toBeUndefined();
    });
});

// ── update-mode row subset ─────────────────────────────────────────────────

describe("schemaSubsetForKeys", () => {
    const fields = editableEntityFields(createEntityFields());

    it("picks the fields for the given keys in key order", () => {
        expect(Object.keys(schemaSubsetForKeys(fields, ["amount", "title"]))).toEqual(["amount", "title"]);
    });

    it("skips keys without a matching entity field (preserved data, not rows)", () => {
        expect(Object.keys(schemaSubsetForKeys(fields, ["ghost", "title", "createdAt"]))).toEqual(["title"]);
    });
});

// ── add-field option list ──────────────────────────────────────────────────

describe("addFieldOptions", () => {
    const fields = editableEntityFields(createEntityFields());

    it("lists the editable fields not yet present", () => {
        expect(addFieldOptions(fields, ["title"])).toEqual([
            { name: "amount", label: "Amount" },
            { name: "customer", label: "customer" }, // label falls back to the name
        ]);
    });

    it("lists everything when the content is empty", () => {
        expect(addFieldOptions(fields, []).map((option) => option.name)).toEqual(["title", "amount", "customer"]);
    });

    it("returns [] when all fields are present", () => {
        expect(addFieldOptions(fields, ["title", "amount", "customer"])).toEqual([]);
    });
});

// ── unmapped-key detection ─────────────────────────────────────────────────

describe("unmappedContentKeys", () => {
    const fields = editableEntityFields(createEntityFields());

    it("reports keys unknown to the form (foreign keys and excluded system fields)", () => {
        expect(unmappedContentKeys({ title: "x", legacy: 1, createdAt: "2020-01-01" }, fields))
            .toEqual(["legacy", "createdAt"]);
    });

    it("is empty when every key is rendered", () => {
        expect(unmappedContentKeys({ title: "x", amount: 2 }, fields)).toEqual([]);
    });
});

// ── compose / merge ────────────────────────────────────────────────────────

describe("composeContent", () => {
    const fields = editableEntityFields(createEntityFields());

    it("create: takes the form values for rendered keys and appends newly set keys", () => {
        const out = composeContent({
            mode: "create",
            current: { title: "old" },
            formValues: { title: "new", amount: 3 },
            renderedFields: fields,
        });
        expect(out).toEqual({ title: "new", amount: 3 });
        expect(Object.keys(out)).toEqual(["title", "amount"]);
    });

    it("create: a cleared field drops out (absence = not provided)", () => {
        expect(composeContent({
            mode: "create",
            current: { title: "old", amount: 3 },
            formValues: { amount: 3 },
            renderedFields: fields,
        })).toEqual({ amount: 3 });
    });

    it("update: a cleared rendered key stays as explicit null (partial-merge semantics)", () => {
        const rendered = schemaSubsetForKeys(fields, ["title", "amount"]);
        expect(composeContent({
            mode: "update",
            current: { title: "old", amount: 3 },
            formValues: { amount: 3 },
            renderedFields: rendered,
        })).toEqual({ title: null, amount: 3 });
    });

    it("preserves unknown and system-field entries untouched (never silently dropped)", () => {
        const out = composeContent({
            mode: "create",
            current: { legacy: { nested: true }, createdAt: "2020-01-01", title: "old", flag: false, zero: 0 },
            formValues: { title: "new" },
            renderedFields: fields,
        });
        expect(out).toEqual({ legacy: { nested: true }, createdAt: "2020-01-01", title: "new", flag: false, zero: 0 });
    });

    it("keeps expression strings flowing through rendered fields as plain strings", () => {
        expect(composeContent({
            mode: "update",
            current: { amount: 1 },
            formValues: { amount: "{{context(total)}}" },
            renderedFields: schemaSubsetForKeys(fields, ["amount"]),
        })).toEqual({ amount: "{{context(total)}}" });
    });

    it("ignores form values without a rendered field (stale payload after a row removal)", () => {
        expect(composeContent({
            mode: "update",
            current: { title: "x" },
            formValues: { title: "x", amount: 3 },
            renderedFields: schemaSubsetForKeys(fields, ["title"]),
        })).toEqual({ title: "x" });
    });

    it("keeps the current key order and appends new keys at the end", () => {
        const out = composeContent({
            mode: "create",
            current: { legacy: 1, amount: 2 },
            formValues: { title: "t", amount: 2 },
            renderedFields: fields,
        });
        expect(Object.keys(out)).toEqual(["legacy", "amount", "title"]);
    });
});
