import type { IField, IFieldMultiple, IFieldReferenceMultiple } from "herp-types";
import { describe, expect, it } from "vitest";
import { ADD_FIELD_CHOICES, addFieldChoiceItems, createAddFieldDraft, nameAddFieldDraft } from "./addFieldChoices";

/**
 * @file Specs for the add-field dialog's kinds: a link to a record of any entity (single
 * referenceMultiple, or an optional list of them created with its items in one go) and the naming
 * of a new list's items.
 */

const bundle = "Bundle.test";

describe("addFieldChoiceItems", () => {
    it("offers a link to a record of any entity, single and as a list", () => {
        const items = addFieldChoiceItems();
        expect(items.referenceMultiple).toBe("Link to a record (any entity)");
        expect(items.referenceMultipleList).toBe("Links to records (any entity)");
        expect(ADD_FIELD_CHOICES.referenceMultipleList.fieldType).toBe("multiple");
        expect(ADD_FIELD_CHOICES.referenceMultipleList.itemsType).toBe("referenceMultiple");
    });

    it("keeps the existing kinds", () => {
        expect(Object.keys(addFieldChoiceItems())).toEqual(expect.arrayContaining([
            "string", "number", "boolean", "date", "enumeration", "reference", "asset", "document", "multiple", "keyValue",
        ]));
    });
});

describe("createAddFieldDraft", () => {
    it("creates a referenceMultiple without allowed entities (any content entity)", () => {
        const draft = createAddFieldDraft("referenceMultiple", bundle, new Set());
        expect(draft).toBeDefined();
        const field = draft?.data as IFieldReferenceMultiple;
        expect(field.fieldType).toBe("referenceMultiple");
        expect(field.references).toEqual([]);
        expect(draft?.extraChanges).toEqual([]);
    });

    it("creates a list whose items are a referenceMultiple, in the list and in the items create", () => {
        const draft = createAddFieldDraft("referenceMultipleList", bundle, new Set());
        expect(draft).toBeDefined();
        const list = draft?.data as IFieldMultiple;
        expect(list.fieldType).toBe("multiple");
        const items = list.items as IFieldReferenceMultiple;
        expect(items.fieldType).toBe("referenceMultiple");
        expect(items.references).toEqual([]);
        expect(items.bundle).toBe(bundle);
        expect(items.label).toBe("Record");

        expect(draft?.extraChanges).toHaveLength(1);
        const create = draft?.extraChanges[0];
        expect(create?.type).toBe("field");
        expect(create?.op.kind).toBe("create");
        if (create?.op.kind !== "create") return;
        expect(create.op.tempHid).toBe(items._hid);
        expect(create.op.data).toEqual(items);
    });

    it("makes a list of links optional, so a record need not link anything", () => {
        const draft = createAddFieldDraft("referenceMultipleList", bundle, new Set());
        expect(draft?.data.optional).toBe(true);
        // Naming keeps it optional.
        if (!draft) throw new Error("no draft");
        expect(nameAddFieldDraft(draft, "links", "Links").data.optional).toBe(true);
    });

    it("keeps a plain list's text items", () => {
        const draft = createAddFieldDraft("multiple", bundle, new Set());
        const items = (draft?.data as IFieldMultiple).items as IField;
        expect(items.fieldType).toBe("string");
    });

    it("refuses an unknown kind", () => {
        expect(createAddFieldDraft("nope", bundle, new Set())).toBeUndefined();
        expect(createAddFieldDraft("toString", bundle, new Set())).toBeUndefined();
    });
});

describe("nameAddFieldDraft", () => {
    it("applies key and label to a single field", () => {
        const draft = createAddFieldDraft("referenceMultiple", bundle, new Set());
        if (!draft) throw new Error("no draft");
        const named = nameAddFieldDraft(draft, "relatedRecord", "Related record");
        expect(named.data.name).toBe("relatedRecord");
        expect(named.data.label).toBe("Related record");
    });

    it("keeps the default label when none is entered", () => {
        const draft = createAddFieldDraft("referenceMultiple", bundle, new Set());
        if (!draft) throw new Error("no draft");
        expect(nameAddFieldDraft(draft, "link").data.label).toBe(draft.data.label);
    });

    it("names a list's items after the list, in the list and in the items create", () => {
        const draft = createAddFieldDraft("referenceMultipleList", bundle, new Set());
        if (!draft) throw new Error("no draft");
        const named = nameAddFieldDraft(draft, "links", "Links");
        const items = (named.data as IFieldMultiple).items as IFieldReferenceMultiple;
        expect(named.data.name).toBe("links");
        expect(items.name).toBe("linksItem");
        expect(items.fieldType).toBe("referenceMultiple");
        const create = named.extraChanges[0];
        if (create?.op.kind !== "create") throw new Error("no items create");
        expect(create.op.data).toEqual(items);
        // The draft it came from stays untouched.
        expect(((draft.data as IFieldMultiple).items as IField).name).not.toBe("linksItem");
    });
});
