import type { IEntity } from "herp-types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import useEntityFieldOptions from "./useEntityFieldOptions";

/**
 * @file Spec of the hook behind the field selector widgets: it reads the entity reference from the
 * form field its option names, loads that entity, and offers its top-level fields. With the widget
 * option `fieldTypes` only fields of these types are offered, also when the list is a new array on
 * every render. Without a chosen entity nothing is loaded. The form and the config read are mocked.
 */

const ENTITY_HID = "Entity.6b08000000000000000000d1";

const form = vi.hoisted(() => ({
    useFormField: vi.fn((_path: string): { value: unknown } | undefined => undefined),
    useConfiguration: vi.fn((_path?: string): { data: unknown } => ({ data: undefined })),
}));

vi.mock("../../../forms/formContext/FormContext", () => ({ useFormField: form.useFormField }));
vi.mock("../../../../utils/useConfiguration", () => ({ default: form.useConfiguration }));

/** An entity with fields of mixed types, some as a definition and one as a bare hid. */
const ENTITY = {
    _hid: ENTITY_HID,
    fields: {
        title: { fieldType: "string", label: "Title" },
        amount: { fieldType: "number", label: "Amount" },
        customer: { fieldType: "reference", label: "Customer" },
        positions: { fieldType: "multiple", label: "Positions" },
        note: "Field__string.6b08000000000000000000d2",
    },
} as unknown as IEntity;

/** The form holds this entity reference (or none) and the entity loads when it is asked for. */
function given(reference: unknown): void {
    form.useFormField.mockImplementation(() => (reference === undefined ? undefined : { value: reference }));
    form.useConfiguration.mockImplementation((path?: string) => ({ data: path ? ENTITY : undefined }));
}

describe("useEntityFieldOptions", () => {
    beforeEach(() => {
        form.useFormField.mockClear();
        form.useConfiguration.mockClear();
    });

    it("reads the entity from the named form field and loads it", () => {
        given(ENTITY_HID);
        const { result } = renderHook(() => useEntityFieldOptions("/targetEntity", ["kind", "create", "inputFields"]));

        expect(form.useFormField).toHaveBeenCalledWith("targetEntity");
        expect(form.useConfiguration).toHaveBeenCalledWith(`/entities/${ENTITY_HID}`);
        expect(result.current.hasEntity).toBe(true);
    });

    it("offers every field without field types", () => {
        given(ENTITY_HID);
        const { result } = renderHook(() => useEntityFieldOptions("/targetEntity", ["inputFields"]));

        expect(result.current.options.map((option) => option.key)).toEqual(["title", "amount", "customer", "positions", "note"]);
    });

    it("offers every field for an empty list of field types", () => {
        given(ENTITY_HID);
        const { result } = renderHook(() => useEntityFieldOptions("/targetEntity", ["inputFields"], []));

        expect(result.current.options).toHaveLength(5);
    });

    it("offers only the fields of the named types", () => {
        given(ENTITY_HID);
        const { result } = renderHook(() => useEntityFieldOptions("/targetEntity", ["inputFields"], ["string", "reference"]));

        expect(result.current.options).toEqual([
            { key: "title", label: "Title" },
            { key: "customer", label: "Customer" },
            { key: "note", label: "note" },
        ]);
    });

    it("keeps the same options when the same types come as a new list", () => {
        given(ENTITY_HID);
        const { result, rerender } = renderHook(({ types }: { types: string[] }) => useEntityFieldOptions("/targetEntity", ["inputFields"], types), {
            initialProps: { types: ["number"] },
        });
        const first = result.current.options;
        rerender({ types: ["number"] });

        expect(result.current.options).toBe(first);
        expect(first.map((option) => option.key)).toEqual(["amount"]);
    });

    it("follows a change of the field types", () => {
        given(ENTITY_HID);
        const { result, rerender } = renderHook(({ types }: { types: string[] }) => useEntityFieldOptions("/targetEntity", ["inputFields"], types), {
            initialProps: { types: ["number"] },
        });
        rerender({ types: ["multiple"] });

        expect(result.current.options.map((option) => option.key)).toEqual(["positions"]);
    });

    it("loads nothing and offers nothing while no entity is chosen", () => {
        given(undefined);
        const { result } = renderHook(() => useEntityFieldOptions("/targetEntity", ["inputFields"], ["string"]));

        expect(form.useConfiguration).toHaveBeenCalledWith(undefined);
        expect(result.current).toEqual({ options: [], hasEntity: false });
    });
});
