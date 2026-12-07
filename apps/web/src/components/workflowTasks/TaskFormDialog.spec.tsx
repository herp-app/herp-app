import type { IWorkflowTaskFileWire, IWorkflowTaskWire } from "herp-types";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the desktop task dialog: `display` tasks show the record instead of a form,
 * acknowledge buttons ("OK" by default), completion only through a button — the close button and
 * Escape leave the task open; a form task carrying a presentation hint (Scan code) renders as the
 * normal form, and every form task opens with the caret in its first field; a task that only takes
 * files (Capture photo) shows its file area, holds the standard button until its minimum of files
 * is uploaded (read from the live inbox entry) and submits without values. The title, the
 * description and the button labels of a task show in the user's language when they have a
 * translation, and are never reported as untranslated. The due time shows in the display zone,
 * never in the zone of the process (run it also under TZ=Europe/Berlin or TZ=Pacific/Auckland).
 * A task its workflow marks cancellable offers "Cancel workflow", which asks first and then
 * cancels the run.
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
const uploadWorkflowTaskFile = vi.fn<(taskHid: string, file: File) => Promise<IWorkflowTaskFileWire>>();
const fetchMyWorkflowTasks = vi.fn<() => Promise<IWorkflowTaskWire[]>>();
const cancelWorkflowTask = vi.fn<(taskHid: string) => Promise<void>>();
vi.mock("./workflowTasksApi", () => ({
    submitWorkflowTask: (taskHid: string, values: Record<string, unknown>, button?: string) => submitWorkflowTask(taskHid, values, button),
    uploadWorkflowTaskFile: (taskHid: string, file: File) => uploadWorkflowTaskFile(taskHid, file),
    removeWorkflowTaskFile: async () => undefined,
    fetchMyWorkflowTasks: () => fetchMyWorkflowTasks(),
    cancelWorkflowTask: (taskHid: string) => cancelWorkflowTask(taskHid),
    workflowTaskFileUrl: (taskHid: string, fileId: string) => `/files/${taskHid}/${fileId}`,
}));

const { TranslationProvider, getTranslations, setTranslationStrings } = await import("../translation/Translation");
const { activeWorkflowTaskAtom, workflowTasksAtom } = await import("./TaskInboxContext");
const { default: TaskFormDialog } = await import("./TaskFormDialog");
const { displayTimeZoneAtom } = await import("../../utils/displayTimeZone");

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

function renderDialog(task: IWorkflowTaskWire, zone?: string) {
    const store = createStore();
    if (zone) store.set(displayTimeZoneAtom, zone);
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
    uploadWorkflowTaskFile.mockReset();
    fetchMyWorkflowTasks.mockReset();
    fetchMyWorkflowTasks.mockResolvedValue([]);
    cancelWorkflowTask.mockReset();
    cancelWorkflowTask.mockResolvedValue(undefined);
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

        // The kit dialog's close button in the title.
        fireEvent.click(screen.getByRole("button", { name: "Close" }));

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

const PHOTO: IWorkflowTaskFileWire = {
    file: "f1", filename: "damage.jpg", contentType: "image/jpeg", size: 5, uploadedBy: "Content__system__users.1", at: "2026-10-26T10:00:00.000Z",
};

/** The task Capture photo creates: no form, an image intake and the camera presentation hint. */
const PHOTO_TASK: IWorkflowTaskWire = {
    _hid: TASK_HID,
    title: "Photograph the damage",
    kind: "form",
    // How the stored task reads back without a form.
    formSchema: {},
    fileIntake: { minFiles: 1, maxFiles: 3, maxBytes: 1024, contentTypes: ["image/jpeg", "image/png", "image/webp"] },
    presentation: { renderer: "camera", options: { allowGallery: true, maxLongEdge: 2560 } },
    files: [],
    buttons: [{ key: "submit", label: "Done", submit: true }, { key: "btn1", label: "No damage", submit: false }],
    dialogSize: "small",
    assigneeRole: "Role.65f000000000000000000001",
    status: "open",
    jobId: "job-1",
    nodeId: "node-1",
};

describe("TaskFormDialog — texts of the task in the user's language", () => {
    const RESOLVE_TASK: IWorkflowTaskWire = {
        ...SCAN_TASK,
        title: "Resolve the scan",
        description: "Write down what was the matter.",
        buttons: [{ key: "submit", submit: true, label: "Mark as resolved" }, { key: "cancel", submit: false, label: "Cancel" }],
    };

    it("shows the title, the description and the button labels translated when they have a translation", () => {
        setTranslationStrings({ "Resolve the scan": "Scan erledigen", "Write down what was the matter.": "Notiere, was los war.", "Mark as resolved": "Als erledigt markieren", Cancel: "Abbrechen" });
        renderDialog(RESOLVE_TASK);

        expect(screen.getByText("Scan erledigen")).toBeTruthy();
        expect(screen.getByText("Notiere, was los war.")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Als erledigt markieren" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "Abbrechen" })).toBeTruthy();
        setTranslationStrings({});
    });

    it("leaves a text without a translation as it is and never reports it: a title often names a record", () => {
        setTranslationStrings({});
        renderDialog({ ...RESOLVE_TASK, title: "Order 2647004 arrived", description: "From Ada Lovelace" });

        expect(screen.getByText("Order 2647004 arrived")).toBeTruthy();
        expect(screen.getByText("From Ada Lovelace")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Mark as resolved" })).toBeTruthy();
        expect(Object.keys(getTranslations())).not.toContain("Order 2647004 arrived");
        expect(Object.keys(getTranslations())).not.toContain("From Ada Lovelace");
        expect(Object.keys(getTranslations())).not.toContain("Mark as resolved");
    });
});

describe("TaskFormDialog — task that takes files", () => {
    it("shows the file area instead of a form error, and holds the standard button below the minimum", () => {
        renderDialog(PHOTO_TASK);

        expect(screen.queryByTestId("form")).toBeNull();
        expect(screen.queryByText("The task form cannot be rendered")).toBeNull();
        expect(screen.getByText("Add photo")).toBeTruthy();
        expect((screen.getByRole("button", { name: "Done" }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole("button", { name: "No damage" }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("reads the files from the live inbox entry and submits without values once the minimum is there", async () => {
        const store = renderDialog(PHOTO_TASK);

        act(() => store.set(workflowTasksAtom, [{ ...PHOTO_TASK, files: [PHOTO] }]));

        await waitFor(() => expect((screen.getByRole("button", { name: "Done" }) as HTMLButtonElement).disabled).toBe(false));
        expect(screen.getByAltText("damage.jpg").getAttribute("src")).toBe(`/files/${TASK_HID}/f1`);
        fireEvent.click(screen.getByRole("button", { name: "Done" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "submit");
    });

    it("uploads a picked file and refreshes the inbox", async () => {
        uploadWorkflowTaskFile.mockResolvedValue(PHOTO);
        fetchMyWorkflowTasks.mockResolvedValue([{ ...PHOTO_TASK, files: [PHOTO] }]);
        const store = renderDialog(PHOTO_TASK);
        const input = document.querySelector('input[type="file"]') as HTMLInputElement;
        expect(input.getAttribute("accept")).toBe("image/jpeg,image/png,image/webp");

        fireEvent.change(input, { target: { files: [new File(["bytes"], "damage.jpg", { type: "image/jpeg" })] } });

        await waitFor(() => expect(uploadWorkflowTaskFile).toHaveBeenCalledWith(TASK_HID, expect.any(File)));
        await waitFor(() => expect(store.get(workflowTasksAtom)[0]?.files).toEqual([PHOTO]));
    });

    it("completes through a custom button without files", async () => {
        const store = renderDialog(PHOTO_TASK);

        fireEvent.click(screen.getByRole("button", { name: "No damage" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "btn1");
    });
});

describe("TaskFormDialog — due time", () => {
    it("shows the due time in the display zone", () => {
        const store = renderDialog({ ...DISPLAY_TASK, due: "2026-03-28T23:30:00.000Z" }, "America/New_York");

        // The innermost element whose text starts with the due line.
        const dueText = () => screen.getAllByText((_content, element) => /^Due: /.test(element?.textContent ?? "")).at(-1)?.textContent;
        expect(dueText()).toMatch(/\b28\b/);
        expect(dueText()).toMatch(/\b(7|19):30:00\b/);

        // The zone comes from the atom. In Berlin it is already the 29th.
        act(() => { store.set(displayTimeZoneAtom, "Europe/Berlin"); });
        expect(dueText()).toMatch(/\b29\b/);
        expect(dueText()).toMatch(/\b(12|00?):30:00\b/);
    });
});

describe("TaskFormDialog — cancellable task", () => {
    it("offers cancelling only when the workflow allows it", () => {
        renderDialog(SCAN_TASK);
        expect(screen.queryByRole("button", { name: "Cancel workflow" })).toBeNull();
    });

    it("asks first, then cancels the run and closes", async () => {
        const store = renderDialog({ ...SCAN_TASK, cancellable: true });

        fireEvent.click(screen.getByRole("button", { name: "Cancel workflow" }));
        expect(cancelWorkflowTask).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));

        await waitFor(() => expect(store.get(activeWorkflowTaskAtom)).toBeUndefined());
        expect(cancelWorkflowTask).toHaveBeenCalledWith(TASK_HID);
        expect(submitWorkflowTask).not.toHaveBeenCalled();
    });

    it("keeps the task when the user changes their mind", () => {
        const store = renderDialog({ ...SCAN_TASK, cancellable: true });

        fireEvent.click(screen.getByRole("button", { name: "Cancel workflow" }));
        fireEvent.click(screen.getByRole("button", { name: "Keep" }));

        expect(cancelWorkflowTask).not.toHaveBeenCalled();
        expect(store.get(activeWorkflowTaskAtom)).toBeDefined();
        expect(screen.getByRole("button", { name: "Cancel workflow" })).toBeTruthy();
    });
});
