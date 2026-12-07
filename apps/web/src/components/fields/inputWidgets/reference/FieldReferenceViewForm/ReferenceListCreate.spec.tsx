// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ReferenceListCreate from "./ReferenceListCreate";

/**
 * @file Spec of creating a new record for a list of references (a customer's addresses): the list's
 * own "Create new Address" button opens the record's form below the list when it is small, else the record
 * window; the saved record is added to the list, Cancel leaves the list as it was. While the form is
 * open the list knows it (to place its add button below the form).
 */

vi.mock("../../../../translation/Translation", () => {
    const t = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input);
    return { default: ({ children }: { children: string }) => <>{children}</>, t, useT: () => t };
});

let placement: { inline: boolean; window: boolean } = { inline: true, window: false };
vi.mock("./useRecordFormPlacement", () => ({ useRecordFormPlacement: () => placement }));

vi.mock("./InlineRecordForm", () => ({
    default: (props: { formId: string; recordLabel: string; onSaved: (hid: string) => void; onCancel: () => void }) => <section aria-label="inline">
        {props.formId} {props.recordLabel}
        <button type="button" onClick={() => props.onSaved("Content.9")}>save inline</button>
        <button type="button" onClick={props.onCancel}>cancel inline</button>
    </section>,
}));

vi.mock("./ReferenceSelectionModal", () => ({
    default: (props: { open?: boolean; initialAction?: string; onChange: (hid: string) => void; handleClose: () => void }) => props.open
        ? <div aria-label="window">{props.initialAction}<button type="button" onClick={() => props.onChange("Content.10")}>save window</button></div>
        : null,
}));

afterEach(cleanup);

function renderCreate() {
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();
    render(<ReferenceListCreate configuration={{ _hid: "", createForm: "Form.1" }} recordLabel="Address" onCreated={onCreated} onOpenChange={onOpenChange} />);
    return { onCreated, onOpenChange };
}

describe("ReferenceListCreate", () => {
    it("opens a small form below the list and adds the saved record", async () => {
        placement = { inline: true, window: false };
        const { onCreated, onOpenChange } = renderCreate();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create new Address" })); });
        expect(screen.getByRole("region", { name: "inline" }).textContent).toContain("Form.1 Address");
        expect(onOpenChange).toHaveBeenLastCalledWith(true);
        await act(async () => { fireEvent.click(screen.getByText("save inline")); });
        expect(onCreated).toHaveBeenCalledWith("Content.9");
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
        expect(screen.getByRole("button", { name: "Create new Address" })).toBeTruthy();
    });

    it("leaves the list as it was on Cancel", async () => {
        placement = { inline: true, window: false };
        const { onCreated } = renderCreate();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create new Address" })); });
        await act(async () => { fireEvent.click(screen.getByText("cancel inline")); });
        expect(onCreated).not.toHaveBeenCalled();
        expect(screen.queryByRole("region", { name: "inline" })).toBeNull();
    });

    it("opens the record window for a bigger form and adds what it saved", async () => {
        placement = { inline: false, window: true };
        const { onCreated } = renderCreate();
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create new Address" })); });
        expect(screen.getByLabelText("window").textContent).toContain("createForm");
        await act(async () => { fireEvent.click(screen.getByText("save window")); });
        expect(onCreated).toHaveBeenCalledWith("Content.10");
    });
});
