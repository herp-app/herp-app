import { describe, expect, it } from "vitest";
import type { IField, IFieldWidget, IForm, ILayout, ISchema, IWorkflowUserForm } from "herp-types";
import { parseWorkflowUserForm, workflowUserFormSchema } from "herp-types";
import type { DesignerChange } from "../../_shared/save/references";
import {
    WORKFLOW_USER_FORM_ENTITY_HID,
    WORKFLOW_USER_FORM_HID,
    buildDesignerSeedForm,
    rotateTempHids,
    serializeWorkflowUserForm,
    stableHidFromTempHid,
    workflowUserFormSummary,
    completeBlobFields,
    missingBlobFieldHids,
} from "./workflowUserFormDesigner";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function numberField(hid: string, name: string, label: string): IField {
    return {
        _hid: hid, type: "field", bundle: BUNDLE, fieldType: "number", name, label,
    } as IField;
}

function stringField(hid: string, name: string, label: string): IField {
    return {
        _hid: hid, type: "field", bundle: BUNDLE, fieldType: "string", name, label,
    } as IField;
}

function widget(hid: string, name: string): IFieldWidget {
    return {
        _hid: hid, type: "fieldWidget", widgetType: "FieldNumberDefault",
        bundle: BUNDLE, name, label: name, configuration: { _hid: "" },
    } as unknown as IFieldWidget;
}

function layoutDoc(hid: string): ILayout {
    return {
        _hid: hid, type: "layout", bundle: BUNDLE, name: "oneColumn", label: "One column",
        template: true, root: { id: "root", layout: "stack", elements: [{ slot: { id: "main" } }] },
    } as unknown as ILayout;
}

function sampleBlob(): IWorkflowUserForm {
    const quantity = numberField("Field.wfQuantity", "quantity", "Quantity");
    const note = stringField("Field.wfNote", "note", "Note");
    return {
        fields: [quantity, note],
        form: {
            _hid: WORKFLOW_USER_FORM_HID,
            type: "form",
            bundle: BUNDLE,
            name: "workflowUserForm",
            label: "User input form",
            entity: {
                _hid: WORKFLOW_USER_FORM_ENTITY_HID,
                type: "entity",
                bundle: BUNDLE,
                name: "workflowUserForm",
                label: "Form fields",
                fields: { quantity: "Field.wfQuantity", note: "Field.wfNote" },
            },
            layouts: [{
                layout: "Layout.wfMain",
                slots: [
                    { slotId: "main", element: { field: { fieldReference: "Field.wfQuantity" } } },
                    { slotId: "main", element: { field: { fieldReference: "Field.wfNote" } } },
                ],
            }],
        },
        layout: layoutDoc("Layout.wfMain"),
        widgets: [widget("FieldWidget.wfQty", "quantityWidget")],
    } as unknown as IWorkflowUserForm;
}

// ── parse tolerance (legacy plain ISchema, blob, junk) ─────────────────────

describe("parseWorkflowUserForm tolerance", () => {
    it("reads the blob shape", () => {
        const parsed = parseWorkflowUserForm(sampleBlob());
        expect(parsed?.kind).toBe("blob");
    });

    it("treats a legacy plain ISchema as fields-only", () => {
        const parsed = parseWorkflowUserForm({
            quantity: numberField("Field.legacy", "quantity", "Quantity"),
        });
        expect(parsed?.kind).toBe("legacy");
    });

    it("maps absent / empty values to empty and junk to undefined", () => {
        expect(parseWorkflowUserForm(undefined)?.kind).toBe("empty");
        expect(parseWorkflowUserForm(null)?.kind).toBe("empty");
        expect(parseWorkflowUserForm({})?.kind).toBe("empty");
        expect(parseWorkflowUserForm("garbage")).toBeUndefined();
        expect(parseWorkflowUserForm({ fields: "x", form: 42 })).toBeUndefined();
    });
});

// ── blob → designer seed ───────────────────────────────────────────────────

describe("buildDesignerSeedForm", () => {
    it("hydrates the blob's flat entity fields into embedded IFields and re-embeds the layout", () => {
        const parsed = parseWorkflowUserForm(sampleBlob());
        expect(parsed?.kind).toBe("blob");
        const seed = buildDesignerSeedForm(parsed!);

        const entityFields = seed.entity.fields as unknown as Record<string, IField>;
        expect(entityFields.quantity.fieldType).toBe("number");
        expect(entityFields.note.label).toBe("Note");

        const mainEntry = (seed.layouts as Array<{ layout: unknown }>)[0];
        expect((mainEntry.layout as ILayout).root).toBeDefined();
        expect(String((mainEntry.layout as ILayout)._hid)).toBe("Layout.wfMain");
    });

    it("builds a fresh synthetic form for an empty value", () => {
        const seed = buildDesignerSeedForm({ kind: "empty" });
        expect(String(seed._hid)).toBe(WORKFLOW_USER_FORM_HID);
        expect(String(seed.entity._hid)).toBe(WORKFLOW_USER_FORM_ENTITY_HID);
        expect(Object.keys(seed.entity.fields)).toHaveLength(0);
        expect(seed.layouts).toEqual([]);
    });

    it("seeds a legacy schema as entity fields (ensuring hids on hand-written defs)", () => {
        const noHid = { ...numberField("", "quantity", "Quantity"), _hid: "" } as IField;
        const seed = buildDesignerSeedForm({ kind: "legacy", schema: { quantity: noHid } });
        const entityFields = seed.entity.fields as unknown as Record<string, IField>;
        expect(entityFields.quantity.fieldType).toBe("number");
        expect(String(entityFields.quantity._hid)).toBe("Field.workflowLegacy_quantity");
    });

    it("throws on a broken blob (missing field reference) instead of dropping data", () => {
        const blob = sampleBlob();
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields.ghost = "Field.missing";
        const parsed = parseWorkflowUserForm(blob);
        expect(parsed?.kind).toBe("blob");
        expect(() => buildDesignerSeedForm(parsed!)).toThrow(/missing/i);
    });
});

// ── designer session → blob ────────────────────────────────────────────────

describe("serializeWorkflowUserForm", () => {
    function storeFromBlob(blob: IWorkflowUserForm): {
        storeFields: Record<string, IField>;
        storeWidgets: Record<string, IFieldWidget>;
    } {
        const storeFields: Record<string, IField> = {};
        for (const field of blob.fields) storeFields[String(field._hid)] = field;
        const storeWidgets: Record<string, IFieldWidget> = {};
        for (const w of blob.widgets ?? []) storeWidgets[String(w._hid)] = w;
        return { storeFields, storeWidgets };
    }

    it("round-trips an untouched session back to the seeded blob content", () => {
        const blob = sampleBlob();
        const parsed = parseWorkflowUserForm(blob)!;
        const seedForm = buildDesignerSeedForm(parsed);
        const out = serializeWorkflowUserForm({
            seedForm,
            seedLayout: blob.layout,
            ...storeFromBlob(blob),
            changes: [],
        });

        expect(out.fields.map((f) => String(f._hid)).sort()).toEqual(["Field.wfNote", "Field.wfQuantity"]);
        expect((out.form.entity as unknown as { fields: Record<string, string> }).fields)
            .toEqual({ quantity: "Field.wfQuantity", note: "Field.wfNote" });
        // Wire shape restored: layouts reference the layout by hid, the doc
        // itself travels in `layout`.
        expect((out.form.layouts as Array<{ layout: unknown }>)[0].layout).toBe("Layout.wfMain");
        expect(String(out.layout?._hid)).toBe("Layout.wfMain");
        expect(out.widgets?.map((w) => String(w._hid))).toEqual(["FieldWidget.wfQty"]);
    });

    it("prefers the session's form / entity / layout ops over the seed", () => {
        const blob = sampleBlob();
        const parsed = parseWorkflowUserForm(blob)!;
        const seedForm = buildDesignerSeedForm(parsed);
        const store = storeFromBlob(blob);
        const newField = stringField("__tmp_field_ab12", "comment", "Comment");
        store.storeFields["__tmp_field_ab12"] = newField;

        const changes: DesignerChange[] = [
            {
                type: "form",
                op: {
                    kind: "update",
                    hid: WORKFLOW_USER_FORM_HID,
                    data: {
                        ...seedForm,
                        entity: WORKFLOW_USER_FORM_ENTITY_HID,
                        layouts: [{
                            layout: "Layout.wfMain",
                            slots: [{ slotId: "main", element: { field: { fieldReference: "__tmp_field_ab12" } } }],
                        }],
                    },
                },
            },
            {
                type: "entity",
                op: {
                    kind: "update",
                    hid: WORKFLOW_USER_FORM_ENTITY_HID,
                    data: {
                        ...seedForm.entity,
                        fields: {
                            quantity: "Field.wfQuantity",
                            note: "Field.wfNote",
                            comment: "__tmp_field_ab12",
                        },
                    },
                },
            },
        ];

        const out = serializeWorkflowUserForm({
            seedForm,
            seedLayout: blob.layout,
            ...store,
            changes,
        });

        // The new field survives with its tempHid ROTATED to a stable hid —
        // in the field list, the entity map and the slot reference alike.
        const stable = stableHidFromTempHid("__tmp_field_ab12");
        expect(stable).toBe("Field.workflow_ab12");
        expect(out.fields.map((f) => String(f._hid))).toContain(stable);
        expect((out.form.entity as unknown as { fields: Record<string, string> }).fields.comment).toBe(stable);
        const slots = (out.form.layouts as Array<{ slots: Array<{ element: { field: { fieldReference: string } } }> }>)[0].slots;
        expect(slots[0].element.field.fieldReference).toBe(stable);
        expect(JSON.stringify(out)).not.toContain("__tmp_");
    });

    it("embeds a template main layout from the fetched layout list", () => {
        const parsed = parseWorkflowUserForm(undefined)!;
        const seedForm = buildDesignerSeedForm(parsed);
        const template = layoutDoc("Layout.templateOne");
        const changes: DesignerChange[] = [{
            type: "form",
            op: {
                kind: "update",
                hid: WORKFLOW_USER_FORM_HID,
                data: {
                    ...seedForm,
                    entity: WORKFLOW_USER_FORM_ENTITY_HID,
                    layouts: [{ layout: "Layout.templateOne", slots: [] }],
                },
            },
        }];
        const out = serializeWorkflowUserForm({
            seedForm,
            storeFields: {},
            storeWidgets: {},
            changes,
            layoutsByHid: { "Layout.templateOne": template },
        });
        expect(String(out.layout?._hid)).toBe("Layout.templateOne");
    });

    it("serialized blobs parse and validate again (self-contained round trip)", () => {
        const blob = sampleBlob();
        const parsed = parseWorkflowUserForm(blob)!;
        const seedForm = buildDesignerSeedForm(parsed);
        const out = serializeWorkflowUserForm({
            seedForm,
            seedLayout: blob.layout,
            ...storeFromBlob(blob),
            changes: [],
        });
        const reparsed = parseWorkflowUserForm(out);
        expect(reparsed?.kind).toBe("blob");
        const schema = workflowUserFormSchema(reparsed!);
        expect(Object.keys(schema).sort()).toEqual(["note", "quantity"]);
        expect((schema as unknown as Record<string, IField>).quantity.fieldType).toBe("number");
    });
});

// ── tempHid rotation ───────────────────────────────────────────────────────

describe("rotateTempHids", () => {
    it("rotates widget and layout temp hids into their own namespaces", () => {
        expect(stableHidFromTempHid("__tmp_inputWidget_x1")).toBe("FieldWidget.workflow_x1");
        expect(stableHidFromTempHid("__tmp_displayWidget_x2")).toBe("FieldWidget.workflow_x2");
        expect(stableHidFromTempHid("__tmp_layout_x3")).toBe("Layout.workflow_x3");
        expect(stableHidFromTempHid("not-a-temp")).toBe("not-a-temp");
    });

    it("rotates values AND object keys deeply", () => {
        const rotated = rotateTempHids({
            "__tmp_field_k": { ref: "__tmp_inputWidget_w", list: ["__tmp_field_k", "plain"] },
        });
        expect(rotated).toEqual({
            "Field.workflow_k": { ref: "FieldWidget.workflow_w", list: ["Field.workflow_k", "plain"] },
        });
    });
});

// ── sidebar summary ────────────────────────────────────────────────────────

describe("workflowUserFormSummary", () => {
    it("lists blob fields via the entity map (label · type)", () => {
        const parsed = parseWorkflowUserForm(sampleBlob())!;
        const summary = workflowUserFormSummary(parsed);
        expect(summary).toEqual([
            { name: "quantity", label: "Quantity", fieldType: "number" },
            { name: "note", label: "Note", fieldType: "string" },
        ]);
    });

    it("lists legacy schema entries and skips unresolvable blob references", () => {
        expect(workflowUserFormSummary({
            kind: "legacy",
            schema: { quantity: numberField("Field.x", "quantity", "Quantity") } as unknown as ISchema,
        })).toEqual([{ name: "quantity", label: "Quantity", fieldType: "number" }]);

        const blob = sampleBlob();
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields.ghost = "Field.missing";
        const summary = workflowUserFormSummary(parseWorkflowUserForm(blob)!);
        expect(summary.map((s) => s.name)).toEqual(["quantity", "note"]);
    });

    it("is empty for an unconfigured node", () => {
        expect(workflowUserFormSummary({ kind: "empty" })).toEqual([]);
    });
});

describe('blob completion (referenced library fields)', () => {
    const libraryField = (hid: string, name: string): IField =>
        ({ _hid: hid, type: 'field', bundle: BUNDLE, fieldType: 'string', name, label: name } as IField);

    function blobWithReferences(): IWorkflowUserForm {
        return {
            fields: [],
            form: {
                _hid: 'Form.workflowUserForm', type: 'form', bundle: BUNDLE,
                name: 'workflowUserForm', label: 'User input form',
                entity: {
                    _hid: 'Entity.workflowUserForm', type: 'entity', bundle: BUNDLE,
                    name: 'workflowUserForm', label: 'Form fields',
                    fields: { street: 'Field__string.613b000000000000000000c1', city: 'Field__string.613b000000000000000000c2' },
                },
                layouts: [],
            } as unknown as IForm,
            widgets: [],
        };
    }

    it('detects entity references the blob does not carry', () => {
        expect(missingBlobFieldHids(blobWithReferences()).sort()).toEqual([
            'Field__string.613b000000000000000000c1',
            'Field__string.613b000000000000000000c2',
        ]);
    });

    it('fetch-completes missing fields and tolerates per-hid failures', async () => {
        const completed = await completeBlobFields(blobWithReferences(), async (hid) =>
            hid.endsWith('c1') ? libraryField(hid, 'street') : undefined);
        expect(completed.fields.map((field) => String(field._hid))).toEqual(['Field__string.613b000000000000000000c1']);
        // Nothing missing → unchanged blob instance.
        const selfContained = { ...blobWithReferences(), fields: [libraryField('Field__string.613b000000000000000000c1', 'street'), libraryField('Field__string.613b000000000000000000c2', 'city')] };
        expect(await completeBlobFields(selfContained, async () => { throw new Error('must not fetch'); })).toBe(selfContained);
    });
});
