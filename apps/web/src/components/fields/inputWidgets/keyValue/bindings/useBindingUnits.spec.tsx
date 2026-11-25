import { describe, expect, it } from "vitest";
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { IFormFieldState } from "herp-types";
import { FormInstanceContext, fieldKey, fieldPathsAtom, fieldStateAtomFamily } from "../../../../forms/formContext/atoms";
import { resolveBindingStructure } from "./bindingStructure";
import { calculationFieldPaths, calculationSchema } from "./bindingFixtures";
import { useBindingUnits } from "./useBindingUnits";

/**
 * @file Specs of the form-state hook of the bindings widget: the units come with their stable ids
 * and selected blocks from the field states, follow a block switch, and stay the same object when
 * an unrelated field changes (the widget does not re-render on typing elsewhere).
 */

function stateOf(path: string, value: unknown): IFormFieldState {
    return {
        _hid: `Field.${path}`,
        initialValue: value,
        value,
        touched: false,
        changed: false,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        path: path.split("."),
        schemaPath: path.split("."),
        excluded: false,
    };
}

function seededForm(formId: string) {
    const store = createStore();
    store.set(fieldPathsAtom, { [formId]: calculationFieldPaths });
    const seed: Record<string, unknown> = {
        "calculationBlocks.0.blocks.0._hid": "Item.aaaaaaaaaaaaaaaaaaaaaaaa",
        "calculationBlocks.0.blocks.0": "size",
        "calculationBlocks.0.blocks.1._hid": "Item.bbbbbbbbbbbbbbbbbbbbbbbb",
        "calculationBlocks.0.blocks.1": "material",
        "calculationBlocks.1.blocks.0": "size",
        "calculationBlocks.0.title": "Sign",
    };
    for (const [path, value] of Object.entries(seed)) store.set(fieldStateAtomFamily(fieldKey(formId, path)), stateOf(path, value));
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}><FormInstanceContext.Provider value={formId}>{children}</FormInstanceContext.Provider></Provider>
    );
    return { store, wrapper };
}

const structure = resolveBindingStructure(calculationSchema, ["templateBindings"], "calculationBlocks.blocks");

describe("useBindingUnits", () => {
    it("reads each block's stable id and selected block from the form", () => {
        const { wrapper } = seededForm("Form.bindings-ids");
        const { result } = renderHook(() => useBindingUnits(structure), { wrapper });
        expect(result.current.map((unit) => [unit.path, unit.itemId, unit.blockKey])).toEqual([
            ["calculationBlocks.0.blocks.0", "Item.aaaaaaaaaaaaaaaaaaaaaaaa", "size"],
            ["calculationBlocks.0.blocks.1", "Item.bbbbbbbbbbbbbbbbbbbbbbbb", "material"],
            ["calculationBlocks.1.blocks.0", undefined, "size"],
        ]);
    });

    it("follows a block switch", () => {
        const formId = "Form.bindings-switch";
        const { store, wrapper } = seededForm(formId);
        const { result } = renderHook(() => useBindingUnits(structure), { wrapper });
        act(() => store.set(fieldStateAtomFamily(fieldKey(formId, "calculationBlocks.0.blocks.0")), stateOf("calculationBlocks.0.blocks.0", "material")));
        expect(result.current[0]?.blockKey).toBe("material");
    });

    it("stays the same when a field outside the units changes", () => {
        const formId = "Form.bindings-typing";
        const { store, wrapper } = seededForm(formId);
        const { result } = renderHook(() => useBindingUnits(structure), { wrapper });
        const before = result.current;
        act(() => store.set(fieldStateAtomFamily(fieldKey(formId, "calculationBlocks.0.title")), stateOf("calculationBlocks.0.title", "Sign, large")));
        expect(result.current).toBe(before);
    });

    it("has no units without a structure", () => {
        const { wrapper } = seededForm("Form.bindings-none");
        const { result } = renderHook(() => useBindingUnits(undefined), { wrapper });
        expect(result.current).toEqual([]);
    });
});
