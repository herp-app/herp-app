import type { IField, IForm, ILayout, IWorkflowUserForm } from "herp-types";
import { describe, expect, it } from "vitest";
import { workflowTaskFormConfig } from "./workflowTaskForm";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function stringField(hid: string, name: string): IField {
    return { _hid: hid, type: "field", bundle: BUNDLE, fieldType: "string", name, label: name };
}

function blobFixture(): IWorkflowUserForm {
    const layout: ILayout = {
        _hid: "Layout.70866b7a6a08f4edbfecbce8",
        type: "layout",
        bundle: BUNDLE,
        name: "one_column",
        label: "One Column",
        root: { id: "root", layout: "stack", elements: [{ slot: { id: "main" } }] },
    } as unknown as ILayout;
    const form = {
        _hid: "Form.workflowUserForm",
        type: "form",
        bundle: BUNDLE,
        name: "workflowUserForm",
        label: "User input form",
        entity: {
            _hid: "Entity.workflowUserForm",
            type: "entity",
            bundle: BUNDLE,
            name: "workflowUserForm",
            label: "Form fields",
            fields: { reason: "Field.workflow_1" },
        },
        layouts: [{
            layout: "Layout.70866b7a6a08f4edbfecbce8",
            slots: [{ slotId: "main", element: { field: { fieldReference: "Field.workflow_1" } } }],
        }],
    } as unknown as IForm;
    return {
        fields: [stringField("Field.workflow_1", "reason")],
        form,
        layout,
        widgets: [],
    };
}

describe("workflowTaskFormConfig", () => {
    it("builds schema and layouts from a designer blob", () => {
        const config = workflowTaskFormConfig(blobFixture());
        expect(config).toBeDefined();
        expect(Object.keys(config!.schema)).toEqual(["reason"]);
        expect(config!.layouts).toHaveLength(1);
        // The hid entry is swapped for the snapshotted layout document.
        expect((config!.layouts![0].layout as ILayout).name).toBe("one_column");
        expect(config!.layouts![0].slots).toHaveLength(1);
    });

    it("renders a legacy plain schema without layouts", () => {
        const config = workflowTaskFormConfig({ reason: stringField("Field.workflow_1", "reason") });
        expect(config).toBeDefined();
        expect(Object.keys(config!.schema)).toEqual(["reason"]);
        expect(config!.layouts).toBeUndefined();
    });

    it("yields undefined for empty or unreadable form schemas", () => {
        expect(workflowTaskFormConfig(undefined)).toBeUndefined();
        expect(workflowTaskFormConfig({})).toBeUndefined();
        expect(workflowTaskFormConfig("broken")).toBeUndefined();
    });

    it("yields undefined for a blob with broken field references", () => {
        const blob = blobFixture();
        blob.fields = [];
        expect(workflowTaskFormConfig(blob)).toBeUndefined();
    });

    it("omits layouts when the blob has no layout snapshot", () => {
        const blob = blobFixture();
        delete blob.layout;
        const config = workflowTaskFormConfig(blob);
        expect(config).toBeDefined();
        expect(config!.layouts).toBeUndefined();
    });
});
