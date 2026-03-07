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


    describe("resolveElementWithParent", () => {
        it("should preserve document fields when no children are in the elements array", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {
                        existingSub: {
                            _hid: "Field__string.bbbbbbbbbbbbbbbbbbbbbbbb",
                            name: "existingSub",
                            label: "Existing Sub",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                    },
                } as IFieldDocument,
            });

            // No children referencing "doc" as parent — only an unrelated element
            const state = createState({ elements: [docElement, createElement("other")] });

            // Adding a new unrelated element triggers resolveElementWithParent
            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: createElement("anotherField"),
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).toHaveProperty("existingSub");
            expect(docConfig.fields.existingSub.name).toBe("existingSub");
        });

        it("should update document fields from child elements matched by id", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {},
                } as IFieldDocument,
            });

            const child1 = createElement("child1", { parent: "doc" });
            const state = createState({ elements: [docElement, child1] });

            const child2 = createElement("child2", { parent: "doc" });
            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: child2,
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).toHaveProperty("child1");
            expect(docConfig.fields).toHaveProperty("child2");
        });

        it("should match children by parent HID (not only by id)", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {},
                } as IFieldDocument,
            });

            // Child references parent by HID string, not by element id
            const child = createElement("sub1", {
                parent: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
            });
            const state = createState({ elements: [docElement, child] });

            // Trigger resolveElementWithParent via any action
            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: createElement("trigger"),
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).toHaveProperty("sub1");
        });

        it("should not overwrite existing document fields when adding an unrelated element", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {
                        preExisting: {
                            _hid: "Field__string.cccccccccccccccccccccccc",
                            name: "preExisting",
                            label: "Pre-existing",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                    },
                } as IFieldDocument,
            });

            // Root-level element, not a child of doc
            const rootElem = createElement("rootField", { parent: "Entity.1" });
            const state = createState({ elements: [docElement, rootElem] });

            // Update the root element — should not touch doc's fields
            const result = formDesignerReducer(state, {
                type: "ELEMENT_UPDATE",
                id: "rootField",
                element: { region: "right" },
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).toHaveProperty("preExisting");
        });
    });


    describe("resolveElementWithParent (replace behavior)", () => {
        it("should replace fields from children elements, dropping stale entries", () => {
            // When children exist in the elements array, fields is rebuilt from scratch.
            // This prevents keystroke-by-keystroke name changes from accumulating stale entries.
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {
                        oldName: {
                            _hid: "Field__string.bbbbbbbbbbbbbbbbbbbbbbbb",
                            name: "oldName",
                            label: "Old Name",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                    },
                } as IFieldDocument,
            });

            // Child has been renamed (new name) — old name should NOT persist
            const child = createElement("newName", {
                parent: "doc",
                configuration: {
                    _hid: "Field__string.bbbbbbbbbbbbbbbbbbbbbbbb",
                    name: "newName",
                    label: "New Name",
                    fieldType: "string",
                    type: "field",
                    bundle: "Bundle.1",
                } as IField,
            });
            const state = createState({ elements: [docElement, child] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: createElement("trigger"),
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).toHaveProperty("newName");
            expect(docConfig.fields).not.toHaveProperty("oldName");
        });

        it("should use child element configuration when names match", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {},
                } as IFieldDocument,
            });

            const child = createElement("subField", {
                parent: "doc",
                configuration: {
                    _hid: "Field__string.new",
                    name: "subField",
                    label: "Updated Version",
                    fieldType: "string",
                    type: "field",
                    bundle: "Bundle.1",
                } as IField,
            });
            const state = createState({ elements: [docElement, child] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_SET",
                element: createElement("trigger"),
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields.subField.label).toBe("Updated Version");
        });
    });


    describe("ELEMENT_DELETE (document sub-field removal)", () => {
        it("should remove a deleted sub-field from its parent document's fields", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {
                        child1: {
                            _hid: "Field__string.c1",
                            name: "child1",
                            label: "Child 1",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                        child2: {
                            _hid: "Field__string.c2",
                            name: "child2",
                            label: "Child 2",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                    },
                } as IFieldDocument,
            });

            const child1 = createElement("child1", { parent: "doc" });
            const child2 = createElement("child2", { parent: "doc" });
            const state = createState({ elements: [docElement, child1, child2] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "child1",
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).not.toHaveProperty("child1");
            expect(docConfig.fields).toHaveProperty("child2");
        });

        it("should remove a deleted sub-field matched by parent HID", () => {
            const docElement = createElement("doc", {
                configuration: {
                    _hid: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
                    name: "doc",
                    label: "Document",
                    fieldType: "document",
                    type: "field",
                    bundle: "Bundle.1",
                    fields: {
                        subField: {
                            _hid: "Field__string.sub",
                            name: "subField",
                            label: "Sub Field",
                            fieldType: "string",
                            type: "field",
                            bundle: "Bundle.1",
                        },
                    },
                } as IFieldDocument,
            });

            // Child references parent by HID, not element id
            const child = createElement("subField", {
                parent: "Field__document.aaaaaaaaaaaaaaaaaaaaaaaa",
            });
            const state = createState({ elements: [docElement, child] });

            const result = formDesignerReducer(state, {
                type: "ELEMENT_DELETE",
                id: "subField",
            });

            const docConfig = result.elements.find(e => e.id === "doc")?.configuration as IFieldDocument;
            expect(docConfig.fields).not.toHaveProperty("subField");
        });
    });


    describe("FORM_CONFIGURATION_SET (safety)", () => {
        it("should not overwrite entity even if provided in action", () => {
            const state = createState({
                formConfiguration: {
                    _hid: "Form.1",
                    name: "testForm",
                    label: "Test",
                    entity: { _hid: "Entity.original" } as any,
                } as IForm,
            });

            const result = formDesignerReducer(state, {
                type: "FORM_CONFIGURATION_SET",
                formConfiguration: {
                    label: "Updated",
                    entity: { _hid: "Entity.hacked" } as any,
                },
            });

            expect(result.formConfiguration.label).toBe("Updated");
            expect((result.formConfiguration.entity as any)?._hid).toBe("Entity.original");
        });

        it("should not overwrite layouts even if provided in action", () => {
            const state = createState({
                formConfiguration: {
                    _hid: "Form.1",
                    name: "testForm",
                    label: "Test",
                    layouts: [{ layout: { _hid: "Layout.original" } }] as any,
                } as IForm,
            });

            const result = formDesignerReducer(state, {
                type: "FORM_CONFIGURATION_SET",
                formConfiguration: {
                    label: "Updated",
                    layouts: [{ layout: { _hid: "Layout.hacked" } }] as any,
                },
            });

            expect(result.formConfiguration.label).toBe("Updated");
            expect((result.formConfiguration.layouts as any)?.[0]?.layout?._hid).toBe("Layout.original");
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
