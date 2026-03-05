import { describe, it, expect } from "vitest";
import type { IFormDesignerFieldConfiguration, FormDesignerActions } from "./FormDesignerContext";
import { formDesignerReducer } from "./FormDesignerContext";
import type { IField, IFieldDocument, IForm } from "herp-types";

// Helper to create a minimal valid state
function createState(overrides: Record<string, unknown> = {}) {
    return {
        elements: [] as IFormDesignerFieldConfiguration[],
        layouts: [],
        fieldTypes: [],
        formConfiguration: { _hid: "Form.1", name: "testForm", label: "Test" } as IForm,
        deletedFieldNames: [],
        designerMode: "fields" as const,
        ...overrides,
    };
}

// Helper to create a minimal field element
function createElement(id: string, overrides: Record<string, unknown> = {}): IFormDesignerFieldConfiguration {
    return {
        id,
        region: "middle",
        layoutHid: "Layout.1",
        parent: "Entity.1",
        configuration: {
            _hid: `Field.${id}`,
            name: id,
            label: `Label ${id}`,
            fieldType: "string",
            type: "field",
            bundle: "Bundle.1",
        } as IField,
        ...overrides,
    };
}


describe("FormDesignerContext reducer", () => {

    describe("ELEMENT_SET", () => {
        it("should add a new element", () => {
            const state = createState();
            const element = createElement("field1");

            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element,
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].id).toBe("field1");
        });

        it("should replace an existing element with the same id", () => {
            const existing = createElement("field1");
            const state = createState({ elements: [existing] });

            const updated = createElement("field1", { region: "right" });
            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: updated,
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].region).toBe("right");
        });
    });


    describe("ELEMENT_UPDATE", () => {
        it("should update the element at index 0 (findIndex fix)", () => {
            const element = createElement("field1");
            const state = createState({ elements: [element] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_UPDATE",
                id: "field1",
                element: { region: "left" },
            });

            expect(result.elements[0].region).toBe("left");
        });

        it("should update an element at any index", () => {
            const elements = [createElement("a"), createElement("b"), createElement("c")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_UPDATE",
                id: "b",
                element: { region: "right" },
            });

            expect(result.elements[1].region).toBe("right");
            expect(result.elements[0].region).toBe("middle"); // unchanged
        });

        it("should not modify state when element id is not found", () => {
            const state = createState({ elements: [createElement("field1")] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_UPDATE",
                id: "nonexistent",
                element: { region: "left" },
            });

            expect(result.elements[0].region).toBe("middle");
        });
    });


    describe("ELEMENT_DELETE", () => {
        it("should remove the element", () => {
            const state = createState({
                elements: [createElement("field1"), createElement("field2")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].id).toBe("field2");
        });

        it("should track deleted field name for non-new elements", () => {
            const state = createState({
                elements: [createElement("field1")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(result.deletedFieldNames).toContain("field1");
        });

        it("should NOT track deleted field name for new elements", () => {
            const state = createState({
                elements: [createElement("field1", { isNew: true })],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(result.elements).toHaveLength(0);
            expect(result.deletedFieldNames).toHaveLength(0);
        });

        it("should remove children of a document field", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field.doc",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {},
                } as IFieldDocument,
            });
            const childElement = createElement("child1", { parent: "doc" });

            const state = createState({
                elements: [docElement, childElement, createElement("other")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "doc",
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].id).toBe("other");
        });

        it("should close edit sidebar if deleted field was being edited", () => {
            const state = createState({
                elements: [createElement("field1")],
                editFieldById: "field1",
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(result.editFieldById).toBeUndefined();
        });

        it("should keep edit sidebar open for a different field", () => {
            const state = createState({
                elements: [createElement("field1"), createElement("field2")],
                editFieldById: "field2",
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(result.editFieldById).toBe("field2");
        });

        it("should be a no-op for nonexistent id", () => {
            const state = createState({
                elements: [createElement("field1")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "nonexistent",
            });

            expect(result.elements).toHaveLength(1);
            expect(result.deletedFieldNames).toHaveLength(0);
        });
    });


    describe("ELEMENT_CONFIGURATION_SET", () => {
        it("should replace configuration while preserving _hid", () => {
            const state = createState({
                elements: [createElement("field1")],
            });

            const newConfig = {
                _hid: "SHOULD_BE_IGNORED",
                name: "renamedField",
                label: "Renamed",
                fieldType: "number",
                type: "field",
                bundle: "Bundle.1",
            } as unknown as IField;

            const result = formDesignerReducer(state, {
                type: "ELEMENT_CONFIGURATION_SET",
                id: "field1",
                configuration: newConfig,
            });

            expect(result.elements[0].configuration._hid).toBe("Field.field1");
            expect(result.elements[0].configuration.name).toBe("renamedField");
            expect(result.elements[0].configuration.fieldType).toBe("number");
        });
    });


    describe("ELEMENT_CONFIGURATION_UPDATE", () => {
        it("should merge configuration while preserving _hid", () => {
            const state = createState({
                elements: [createElement("field1")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_CONFIGURATION_UPDATE",
                id: "field1",
                configuration: { label: "Updated Label" },
            });

            expect(result.elements[0].configuration._hid).toBe("Field.field1");
            expect(result.elements[0].configuration.label).toBe("Updated Label");
            expect(result.elements[0].configuration.name).toBe("field1"); // preserved
        });
    });


    describe("EDIT_FIELD / CLOSE_EDIT_FIELD", () => {
        it("should set editFieldById", () => {
            const state = createState();

            const result = formDesignerReducer(state, {
                type: "EDIT_FIELD",
                id: "field1",
            });

            expect(result.editFieldById).toBe("field1");
        });

        it("should clear editFieldById", () => {
            const state = createState({ editFieldById: "field1" });

            const result = formDesignerReducer(state, {
                type: "CLOSE_EDIT_FIELD",
            });

            expect(result.editFieldById).toBeUndefined();
        });
    });


    describe("LAYOUT_SET", () => {
        it("should add a new layout", () => {
            const state = createState();
            const layout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                regions: [],
            };

            const result = formDesignerReducer(state, {
                type: "LAYOUT_SET",
                layout,
            });

            expect(result.layouts).toHaveLength(1);
            expect(result.layouts[0]._hid).toBe("Layout.1");
        });

        it("should update an existing layout", () => {
            const layout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Original",
                regions: [],
            };
            const state = createState({ layouts: [layout] });

            const result = formDesignerReducer(state, {
                type: "LAYOUT_SET",
                layout: { ...layout, label: "Updated" },
            });

            expect(result.layouts).toHaveLength(1);
            expect(result.layouts[0].label).toBe("Updated");
        });
    });


    describe("FORM_CONFIGURATION_SET", () => {
        it("should merge form configuration", () => {
            const state = createState();

            const result = formDesignerReducer(state, {
                type: "FORM_CONFIGURATION_SET",
                formConfiguration: { label: "Updated Form" },
            });

            expect(result.formConfiguration.label).toBe("Updated Form");
            expect(result.formConfiguration.name).toBe("testForm"); // preserved
        });
    });


    describe("ELEMENT_REORDER", () => {
        it("should move element before target", () => {
            const elements = [createElement("a"), createElement("b"), createElement("c")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "c",
                targetId: "a",
                position: "before",
            });

            expect(result.elements.map(e => e.id)).toEqual(["c", "a", "b"]);
        });

        it("should move element after target", () => {
            const elements = [createElement("a"), createElement("b"), createElement("c")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "a",
                targetId: "b",
                position: "after",
            });

            expect(result.elements.map(e => e.id)).toEqual(["b", "a", "c"]);
        });

        it("should move first element to last position", () => {
            const elements = [createElement("a"), createElement("b"), createElement("c")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "a",
                targetId: "c",
                position: "after",
            });

            expect(result.elements.map(e => e.id)).toEqual(["b", "c", "a"]);
        });

        it("should move last element to first position", () => {
            const elements = [createElement("a"), createElement("b"), createElement("c")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "c",
                targetId: "a",
                position: "before",
            });

            expect(result.elements.map(e => e.id)).toEqual(["c", "a", "b"]);
        });

        it("should be a no-op for nonexistent id", () => {
            const elements = [createElement("a"), createElement("b")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "nonexistent",
                targetId: "a",
                position: "before",
            });

            expect(result.elements.map(e => e.id)).toEqual(["a", "b"]);
        });

        it("should be a no-op for nonexistent targetId", () => {
            const elements = [createElement("a"), createElement("b")];
            const state = createState({ elements });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_REORDER",
                id: "a",
                targetId: "nonexistent",
                position: "after",
            });

            expect(result.elements.map(e => e.id)).toEqual(["a", "b"]);
        });
    });


    describe("SET_DESIGNER_MODE", () => {
        it("should set mode to layout", () => {
            const state = createState({ designerMode: "fields" });

            const result = formDesignerReducer(state, {
                type: "SET_DESIGNER_MODE",
                mode: "layout",
            });

            expect(result.designerMode).toBe("layout");
        });

        it("should set mode back to fields", () => {
            const state = createState({ designerMode: "layout" });

            const result = formDesignerReducer(state, {
                type: "SET_DESIGNER_MODE",
                mode: "fields",
            });

            expect(result.designerMode).toBe("fields");
        });

        it("should not affect other state fields", () => {
            const elements = [createElement("field1")];
            const state = createState({ elements, editFieldById: "field1", designerMode: "fields" });

            const result = formDesignerReducer(state, {
                type: "SET_DESIGNER_MODE",
                mode: "layout",
            });

            expect(result.designerMode).toBe("layout");
            expect(result.elements).toHaveLength(1);
            expect(result.editFieldById).toBe("field1");
        });
    });


    describe("immutability", () => {
        it("should not mutate the original state", () => {
            const state = createState({
                elements: [createElement("field1")],
            });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "field1",
            });

            expect(state.elements).toHaveLength(1);
            expect(result.elements).toHaveLength(0);
        });
    });
});
