// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IFieldReferenceViewFormConfiguration } from "../FieldReferenceViewForm/FieldReferenceViewForm";
import FieldMultipleReferencesViewForm from "./FieldMultipleReferencesViewForm";

/**
 * @file Spec of the list widget for several referenced records (a machine's settings): creating
 * and editing open the record's form right below the list or the entry when the form is small, else
 * the record window; choosing from the full list opens the record window, titled by what it does.
 * A record saved below the list is added; one edited below its entry stays in its place.
 */

vi.mock("../../../../translation/Translation", () => {
    const t = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input);
    return { default: ({ children }: { children: string }) => <>{t(children)}</>, t, useT: () => t };
});

const actions = { addValueToMultiple: vi.fn(), removeValueFromMultiple: vi.fn(), setValue: vi.fn() };
vi.mock("../../../../forms/formContext/FormContext", () => ({ useFormActions: () => actions }));
vi.mock("../../../../../utils/useConfiguration", () => ({ default: () => ({ data: undefined }) }));
vi.mock("../../../useFieldAffixes", () => ({ default: () => ({}) }));

let compact = true;
vi.mock("../FieldReferenceViewForm/useRecordFormPlacement", () => ({
    useRecordFormPlacement: (formId: string | undefined) => ({ inline: !!formId && compact, window: !!formId && !compact }),
}));

vi.mock("../FieldReferenceViewForm/InlineRecordForm", () => ({
    default: (props: { formId: string; contentId?: string; recordLabel: string; onSaved: (hid: string) => void }) => <section aria-label={`below ${props.contentId ?? "list"}`}>
        {props.formId} {props.recordLabel}
        <button type="button" onClick={() => props.onSaved(props.contentId ?? "Content.9")}>save below</button>
    </section>,
}));

vi.mock("../FieldReferenceViewForm/ReferenceSelectionModal", () => ({
    default: (props: { open?: boolean; initialAction?: string; recordLabel?: string; multiple?: boolean; value?: string }) => props.open
        ? <div role="dialog" aria-label="record window">{props.initialAction} {props.recordLabel} {props.multiple ? "many" : "one"} {props.value ?? ""}</div>
        : null,
}));

vi.mock("./FieldMultipleReferenceViewFormItem", () => ({
    default: (props: { hid: string; onEdit?: (hid: string) => void }) => <div>
        entry {props.hid}
        <button type="button" onClick={() => props.onEdit?.(props.hid)}>edit {props.hid}</button>
    </div>,
}));

afterEach(() => {
    cleanup();
    Object.values(actions).forEach((spy) => spy.mockClear());
});

type Props = IFieldsInputWidgetProps<string[], IFieldMultiple, IFieldWidget<IFieldReferenceViewFormConfiguration>>;

function renderList() {
    const props = {
        field: { _hid: "Field__multiple.1", label: "Settings", items: { label: "Machine Setting", reference: { type: "Unknown" } }, options: {} },
        path: ["settings"],
        schemaPath: ["settings"],
        value: ["Content.1", "Content.2"],
        widget: { configuration: { _hid: "", selectView: "View.1", createForm: "Form.1", editForm: "Form.2" } },
        formConfiguration: {},
    } as unknown as Props;
    render(<FieldMultipleReferencesViewForm {...props} />);
}

describe("FieldMultipleReferencesViewForm", () => {
    it("creates a small record below the list and adds it", async () => {
        compact = true;
        renderList();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create new Machine Setting" })); });
        expect(screen.getByRole("region", { name: "below list" }).textContent).toContain("Form.1 Machine Setting");
        await act(async () => { fireEvent.click(screen.getByText("save below")); });
        expect(actions.addValueToMultiple).toHaveBeenCalledWith(expect.objectContaining({ value: "Content.9" }));
    });

    it("edits a small record right below its entry and keeps it in its place", async () => {
        compact = true;
        renderList();
        await act(async () => { fireEvent.click(screen.getByText("edit Content.2")); });
        const below = screen.getByRole("region", { name: "below Content.2" });
        expect(below.textContent).toContain("Form.2");
        // Right below the entry it edits, before the next one.
        expect(below.previousElementSibling?.textContent).toContain("entry Content.2");
        expect(screen.queryByRole("dialog")).toBeNull();
        await act(async () => { fireEvent.click(screen.getByText("save below")); });
        expect(actions.setValue).toHaveBeenCalledWith({ fieldPath: ["settings", "1"], value: "Content.2" });
        expect(screen.queryByRole("region", { name: "below Content.2" })).toBeNull();
    });

    it("edits a bigger record in the record window", async () => {
        compact = false;
        renderList();
        await act(async () => { fireEvent.click(screen.getByText("edit Content.1")); });
        expect(screen.getByRole("dialog").textContent).toBe("editForm Machine Setting one Content.1");
        expect(screen.queryByRole("region", { name: "below Content.1" })).toBeNull();
    });

    it("chooses from the full list in the record window, several at once", async () => {
        compact = true;
        renderList();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Select another Machine Setting from the list" })); });
        expect(screen.getByRole("dialog").textContent).toBe("selectView Machine Setting many ");
    });
});
