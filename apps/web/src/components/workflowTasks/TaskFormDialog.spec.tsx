import type { IWorkflowTaskWire } from "herp-types";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the desktop task dialog: `display` tasks show the record instead of a form,
 * acknowledge buttons ("OK" by default), completion only through a button — the close button and
 * Escape leave the task open; a form task carrying a presentation hint (Scan code) renders as the
 * normal form, and every form task opens with the caret in its first field.
 */

// The form's first field arrives with the form — the autofocus waits for it.
vi.mock("../forms/Form", () => ({
    default: function FormProbe() {
        return <div data-testid="form"><input type="hidden" name="_hid" /><input data-testid="form-input" /></div>;
    },
}));
// The record rendering is TaskDisplayBody's business: only what it is asked to show is under test.
vi.mock("./TaskDisplayBody", () => ({
    default: function TaskDisplayBodyProbe({ contentHid, displayHid }: { contentHid: string; displayHid?: string }) {
        return <div data-testid="display">{`${contentHid}|${displayHid ?? "-"}`}</div>;
    },
}));
const submitWorkflowTask = vi.fn<(taskHid: string, values: Record<string, unknown>, button?: string) => Promise<void>>();
vi.mock("./workflowTasksApi", () => ({
    submitWorkflowTask: (taskHid: string, values: Record<string, unknown>, button?: string) => submitWorkflowTask(taskHid, values, button),
}));

const { TranslationProvider } = await import("../translation/Translation");
const { activeWorkflowTaskAtom, workflowTasksAtom } = await import("./TaskInboxContext");
const { default: TaskFormDialog } = await import("./TaskFormDialog");

const TASK_HID = "WorkflowTask.65f000000000000000000007";
const CONTENT_HID = "Content__shop__order.65f000000000000000000009";
const DISPLAY_HID = "Display.65f000000000000000000002";

const DISPLAY_TASK: IWorkflowTaskWire = {
    _hid: TASK_HID,
    title: "New order arrived",
    // The storage default of a display task — the dialog branches on the kind, not on this.
    formSchema: {},
    kind: "display",
    displayTarget: { contentId: CONTENT_HID, display: DISPLAY_HID },
    assigneeRole: "Role.65f000000000000000000001",
    status: "open",
    jobId: "job-1",
    nodeId: "node-1",
};

function renderDialog(task: IWorkflowTaskWire) {
    const store = createStore();
    store.set(workflowTasksAtom, [task]);
    store.set(activeWorkflowTaskAtom, task);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <TranslationProvider enabled={false}>
                    <TaskFormDialog />
                </TranslationProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return store;
}

beforeEach(() => {
    submitWorkflowTask.mockReset();
    submitWorkflowTask.mockResolvedValue(undefined);
});

describe("TaskFormDialog — display task", () => {
    it("shows the record with the default OK button and acknowledges without values", async () => {
        const store = renderDialog(DISPLAY_TASK);

        expect(screen.getByTestId("display").textContent).toBe(`${CONTENT_HID}|${DISPLAY_HID}`);
        expect(screen.queryByTestId("form")).toBeNull();
        expect(screen.queryByRole("button", { name: "Save" })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "OK" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "submit");
    });

    it("fires a custom acknowledge button's key", async () => {
        const store = renderDialog({ ...DISPLAY_TASK, buttons: [{ key: "submit", submit: true }, { key: "btn1", label: "Later" }] });

        fireEvent.click(screen.getByRole("button", { name: "Later" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "btn1");
    });

    it("closing through the close button never acknowledges", () => {
        const store = renderDialog(DISPLAY_TASK);

        fireEvent.click(screen.getByTestId("CloseIcon").closest("button") as HTMLElement);

        expect(store.get(activeWorkflowTaskAtom)).toBeUndefined();
        expect(store.get(workflowTasksAtom)).toHaveLength(1);
        expect(submitWorkflowTask).not.toHaveBeenCalled();
    });

    it("closing with Escape never acknowledges", () => {
        const store = renderDialog(DISPLAY_TASK);

        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

        expect(store.get(activeWorkflowTaskAtom)).toBeUndefined();
        expect(submitWorkflowTask).not.toHaveBeenCalled();
    });
});

/** The task Scan code creates: a plain two-field form plus the scanner presentation hint. */
const SCAN_TASK: IWorkflowTaskWire = {
    _hid: TASK_HID,
    title: "Scan the pallet",
    kind: "form",
    formSchema: {
        code: { _hid: "Field__string.6ad5ff575afa51b6cf6dfae3", type: "field", bundle: "B", fieldType: "string", name: "code", label: "Code" },
        format: { _hid: "Field__string.6ad5ff5780c57f47d1488e83", type: "field", bundle: "B", fieldType: "string", name: "format", label: "Format", optional: true },
    },
    presentation: { renderer: "scanner", field: "code", options: { formatField: "format", formats: ["qr"], pattern: "\\d{13}" } },
    buttons: [{ key: "submit", submit: true }, { key: "btn1", submit: false, label: "No code" }],
    dialogSize: "small",
    assigneeRole: "Role.65f000000000000000000001",
    status: "open",
    jobId: "job-1",
    nodeId: "node-1",
};

describe("TaskFormDialog — form task", () => {
    it("renders a scanner-presented task as the normal form with its buttons", () => {
        renderDialog(SCAN_TASK);

        expect(screen.getByTestId("form")).toBeTruthy();
        expect(screen.queryByText("The task form cannot be rendered")).toBeNull();
        expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "No code" })).toBeTruthy();
    });

    it("puts the caret into the first field (keyboard-wedge scanners type into it)", async () => {
        renderDialog(SCAN_TASK);

        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("form-input")));
    });

    it("completes through a custom button without values", async () => {
        const store = renderDialog(SCAN_TASK);

        fireEvent.click(screen.getByRole("button", { name: "No code" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "btn1");
    });

    it("never focuses a field of a display task", () => {
        renderDialog(DISPLAY_TASK);

        expect(document.activeElement?.tagName).not.toBe("INPUT");
    });
});
