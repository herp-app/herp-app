// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FormActionRef } from "../../../../forms/FormAction";
import { useInlineRecord } from "../../../../../app/modal/inlineRecordContext";
import { useSingleColumnLayout } from "../../../../layout/singleColumnLayout";
import InlineRecordForm from "./InlineRecordForm";

/**
 * @file Spec of a reference field's small form opened right below the field: it names what it does
 * ("New Address"), saves with its own primary button, closes through the form's close guard on
 * Cancel and on Escape, and tells the form inside that it sits below a field (for the "Save changes?"
 * question).
 */

vi.mock("../../../../translation/Translation", () => {
    const t = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input);
    return { default: ({ children }: { children: string }) => <>{children}</>, t, useT: () => t };
});

const saved = vi.fn();
const guard = vi.fn((close: () => void) => close());

vi.mock("./ReferenceSelectionForm", () => ({
    default: forwardRef(function FakeForm(props: { formId: string; contentId?: string; actionRef?: React.MutableRefObject<FormActionRef | null> }, ref) {
        useImperativeHandle(ref, () => ({ onClose: guard }));
        if (props.actionRef) props.actionRef.current = { saved } as unknown as FormActionRef;
        const inline = useInlineRecord();
        const singleColumn = useSingleColumnLayout();
        return <p>form {props.formId} {props.contentId ?? "new"} below {inline?.label}{singleColumn ? ", one column" : ""}</p>;
    }),
}));

vi.mock("../../../../../app/dataContext/DataContext", () => ({
    DataContextProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

afterEach(() => {
    cleanup();
    saved.mockClear();
    guard.mockClear();
});

function renderForm(contentId?: string) {
    const onCancel = vi.fn();
    render(<InlineRecordForm formId="Form.1" contentId={contentId} recordLabel="Address" onSaved={() => undefined} onCancel={onCancel} />);
    return { onCancel };
}

describe("InlineRecordForm", () => {
    it("names a new record, lays its form out in one column, and creates it with its own button", () => {
        renderForm();
        const panel = screen.getByRole("region", { name: "New Address" });
        expect(panel.textContent).toContain("form Form.1 new below Address, one column");
        fireEvent.click(screen.getByRole("button", { name: "Create" }));
        expect(saved).toHaveBeenCalledTimes(1);
    });

    it("names a record being edited and updates it", () => {
        renderForm("Content.7");
        expect(screen.getByRole("region", { name: "Edit Address" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Update" }));
        expect(saved).toHaveBeenCalledTimes(1);
    });

    it("closes through the form's close guard on Cancel and on Escape", async () => {
        const { onCancel } = renderForm();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel" })); });
        expect(guard).toHaveBeenCalledTimes(1);
        expect(onCancel).toHaveBeenCalledTimes(1);
        await act(async () => { fireEvent.keyDown(screen.getByRole("region"), { key: "Escape" }); });
        expect(onCancel).toHaveBeenCalledTimes(2);
    });
});
