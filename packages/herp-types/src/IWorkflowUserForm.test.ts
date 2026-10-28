import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IField } from "./IFields.js";
import type { IWorkflowUserForm } from "./IWorkflowUserForm.js";
import { workflowUserFormSchema } from "./IWorkflowUserForm.js";

/**
 * @file Hydrating a workflow form blob: which `items` are field references and which are values.
 */

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
    _hid: hid, type: "field", bundle: "Bundle.b", name, label: name, fieldType, ...extra,
} as unknown as IField);

const blob = (fields: IField[], top: Record<string, string>): IWorkflowUserForm => ({
    fields,
    form: { entity: { fields: top } },
} as unknown as IWorkflowUserForm);

describe("workflowUserFormSchema", () => {
    it("keeps an enumeration's items as its value map", () => {
        const tone = field("Field.tone", "tone", "enumeration", { items: { positive: "Positive", neutral: "Neutral" } });

        const schema = workflowUserFormSchema({ kind: "blob", blob: blob([tone], { tone: "Field.tone" }) });

        assert.deepEqual((schema.tone as unknown as { items: unknown }).items, { positive: "Positive", neutral: "Neutral" });
    });

    it("resolves a multiple's items hid to the item field", () => {
        const item = field("Field.item", "item", "string");
        const tags = field("Field.tags", "tags", "multiple", { items: "Field.item" });

        const schema = workflowUserFormSchema({ kind: "blob", blob: blob([tags, item], { tags: "Field.tags" }) });

        assert.equal((schema.tags as unknown as { items: IField }).items.name, "item");
    });

    it("still refuses an items hid that is not in the blob", () => {
        const tags = field("Field.tags", "tags", "multiple", { items: "Field.missing" });

        assert.throws(
            () => workflowUserFormSchema({ kind: "blob", blob: blob([tags], { tags: "Field.tags" }) }),
            /references field "Field.missing"/,
        );
    });
});
