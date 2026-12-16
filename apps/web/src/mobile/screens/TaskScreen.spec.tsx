import type { QueryFunctionContext } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import type { IValues, IWorkflowTaskWire } from "herp-types";
import type { MobileTaskButton } from "herp-core";
import type { FormActionRef, FormActionSubmit } from "../../components/forms/FormAction";
import type { MobileShellEvent, PageBridge, PageMessageBody } from "../bridge/pageBridge";
import { describe, it, expect, vi } from "vitest";
import { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import Axios, { AxiosError } from "axios";

/**
 * @file Unit tests of the task screen: a failed refetch keeps the form with a warning, a 404 ends
 * the screen on refetch and on first load; the task's buttons go to the shell's task bar (never
 * rendered in the page), a `pressButton` runs the form submit (validation included) or the display
 * acknowledge, busy disables the bar, and the bar is removed once the task is no longer open or the
 * screen unmounts; the shell's `viewport` inset pads the content. A press blurs the focused field
 * first (blur-committed values reach the submit), an open page overlay removes the bar and blocks
 * presses, and the focused field is scrolled above the bar. A display task completes only
 * through a button and never through the shell's close; a form task with a presentation hint the
 * page does not render natively (Scan code's scanner) shows its form; a task that only takes files
 * (Capture photo) shows its file area with the camera picker and submits without values.
 */

// The mounted task form: counts mounts and unmounts — an unmount loses the unsaved values. Its
// imperative save delivers `formProbe.values`, or fails validation while `formProbe.valid` is off.
// Its one field commits `formProbe.commitOnBlur` into the values when it loses focus (like a number
// field resolving "2*3").
const formLife = { mounts: 0, unmounts: 0 };
const formProbe: { valid: boolean; values: IValues; commitOnBlur?: IValues } = { valid: true, values: { _hid: "", code: "4006381333931" } };
vi.mock("../../components/forms/Form", () => ({
    default: function FormProbe({ actionRef, onSubmit }: { actionRef: React.MutableRefObject<FormActionRef | null>; onSubmit: FormActionSubmit }) {
        useEffect(() => {
            formLife.mounts += 1;
            actionRef.current = {
                saved: (callback) => {
                    if (!formProbe.valid) {
                        callback?.(false);
                        return;
                    }
                    void onSubmit(formProbe.values, () => undefined).then(() => callback?.(true));
                },
                validate: () => undefined,
                validateSync: () => [],
                hasUserEdits: () => false,
            };
            return () => {
                formLife.unmounts += 1;
                actionRef.current = null;
            };
        }, [actionRef, onSubmit]);
        const commit = () => {
            if (formProbe.commitOnBlur) formProbe.values = { ...formProbe.values, ...formProbe.commitOnBlur };
        };
        return <div data-testid="form"><input data-testid="field" onBlur={commit} /></div>;
    },
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
// Every task has a form here, except a task without a form schema (Capture photo opened as the page).
vi.mock("../../components/workflowTasks/workflowTaskForm", () => ({
    workflowTaskFormConfig: (formSchema: unknown) => (formSchema === undefined ? undefined : { schema: {} }),
}));
// The record rendering is TaskDisplayBody's business (see DisplayScreen.spec): only what it is
// asked to show is under test here.
vi.mock("../../components/workflowTasks/TaskDisplayBody", () => ({
    default: function TaskDisplayBodyProbe({ contentHid, displayHid }: { contentHid: string; displayHid?: string }) {
        return <div data-testid="display">{`${contentHid}|${displayHid ?? "-"}`}</div>;
    },
}));
const submitWorkflowTask = vi.fn<(taskHid: string, values: Record<string, unknown>, button?: string) => Promise<void>>();
vi.mock("../../components/workflowTasks/workflowTasksApi", () => ({
    submitWorkflowTask: (taskHid: string, values: Record<string, unknown>, button?: string) => submitWorkflowTask(taskHid, values, button),
    uploadWorkflowTaskFile: async () => undefined,
    removeWorkflowTaskFile: async () => undefined,
    workflowTaskFileUrl: (taskHid: string, fileId: string) => `/files/${taskHid}/${fileId}`,
}));

const { TranslationProvider } = await import("../../components/translation/Translation");
const { default: TaskScreen } = await import("./TaskScreen");

const TASK_HID = "WorkflowTask.65f000000000000000000007";

const TASK: IWorkflowTaskWire = {
    _hid: TASK_HID,
    title: "Check the delivery",
    formSchema: {},
    assigneeRole: "Role.65f000000000000000000001",
    status: "open",
    jobId: "job-1",
    nodeId: "node-1",
};

function httpError(status: number): AxiosError {
    const response: AxiosResponse = {
        data: {},
        status,
        statusText: String(status),
        headers: {},
        config: { headers: Axios.defaults.headers.common },
    } as AxiosResponse;
    return new AxiosError(`status ${status}`, "ERR_BAD_RESPONSE", undefined, undefined, response);
}

const CONTENT_HID = "Content__shop__order.65f000000000000000000009";
const DISPLAY_HID = "Display.65f000000000000000000002";

const DISPLAY_TASK: IWorkflowTaskWire = {
    ...TASK,
    title: "New order arrived",
    // The storage default of a display task — the screen branches on the kind, not on this.
    formSchema: {},
    kind: "display",
    displayTarget: { contentId: CONTENT_HID, display: DISPLAY_HID },
    buttons: [{ key: "submit", submit: true, label: "OK" }, { key: "btn1", submit: true, label: "Later" }],
};

/** Answers the task route with the task until `failWith` holds an error. */
function serverWith(state: { failWith?: unknown }, task: IWorkflowTaskWire = TASK) {
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        if (path !== `/workflows/tasks/${TASK_HID}`) throw new Error(`unexpected request ${path}`);
        if (state.failWith) throw state.failWith;
        return task;
    });
    // Silent logger: the failures are the scenario, not noise for the test output.
    const quiet = () => undefined;
    return new QueryClient({ defaultOptions: { queries: { queryFn, retryDelay: 0 } }, logger: { log: quiet, warn: quiet, error: quiet } });
}

type FakeBridge = Pick<PageBridge, "post" | "subscribe"> & {
    posts: PageMessageBody[];
    /** The shell sends an event to the page. */
    emit: (event: MobileShellEvent) => void;
};

function fakeBridge(): FakeBridge {
    const listeners = new Set<(event: MobileShellEvent) => void>();
    const posts: PageMessageBody[] = [];
    return {
        posts,
        post: (message) => {
            posts.push(message);
            return true;
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        emit: (event) => {
            act(() => {
                for (const listener of [...listeners]) listener(event);
            });
        },
    };
}

type TaskBarPost = { buttons: MobileTaskButton[]; busy: boolean };

/** Every `taskButtons` the page posted, in order. */
function taskBars(bridge: FakeBridge): TaskBarPost[] {
    return bridge.posts.flatMap((message) => (message.type === "taskButtons" ? [{ buttons: message.buttons, busy: message.busy }] : []));
}

function lastTaskBar(bridge: FakeBridge): TaskBarPost | undefined {
    const bars = taskBars(bridge);
    return bars[bars.length - 1];
}

function pressButton(bridge: FakeBridge, key: string): void {
    bridge.emit({ v: 1, type: "pressButton", session: "s", key });
}

function renderScreen(client: QueryClient, callbacks: { onSubmitted?: () => void; onClose?: () => void; bridge?: FakeBridge } = {}) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <TranslationProvider enabled={false}>
                    <TaskScreen
                        bridge={callbacks.bridge ?? fakeBridge()}
                        taskHid={TASK_HID}
                        closeRef={{ current: null }}
                        onLoaded={vi.fn()}
                        onSubmitted={callbacks.onSubmitted ?? vi.fn()}
                        onClose={callbacks.onClose ?? vi.fn()}
                    />
                </TranslationProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

describe("TaskScreen", () => {
    it("keeps the mounted form when a background refetch fails", async () => {
        formLife.mounts = 0;
        formLife.unmounts = 0;
        const state: { failWith?: unknown } = {};
        const client = serverWith(state);
        renderScreen(client);
        await screen.findByTestId("form");

        // Resume with the network still down (or the server restarting): the refetch fails.
        state.failWith = httpError(503);
        await act(async () => {
            await client.invalidateQueries();
        });

        await screen.findByText("The task could not be refreshed.");
        expect(screen.getByTestId("form")).toBeTruthy();
        expect(screen.queryByText("This task is not available to you.")).toBeNull();
        expect(formLife).toEqual({ mounts: 1, unmounts: 0 });

        // The next successful refetch clears the warning.
        state.failWith = undefined;
        await act(async () => {
            await client.invalidateQueries();
        });
        await waitFor(() => expect(screen.queryByText("The task could not be refreshed.")).toBeNull());
        expect(formLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    it("ends the screen when the task is gone for the user", async () => {
        const state: { failWith?: unknown } = {};
        const client = serverWith(state);
        renderScreen(client);
        await screen.findByTestId("form");

        state.failWith = httpError(404);
        await act(async () => {
            await client.invalidateQueries();
        });

        await screen.findByText("This task is not available to you.");
        expect(screen.queryByTestId("form")).toBeNull();
    });

    it("reports a task that cannot be loaded at all", async () => {
        const client = serverWith({ failWith: httpError(404) });
        renderScreen(client);

        await screen.findByText("This task is not available to you.");
        expect(screen.queryByTestId("form")).toBeNull();
    });

    it("shows a display task's record and acknowledges through the shell's task bar", async () => {
        submitWorkflowTask.mockReset();
        submitWorkflowTask.mockResolvedValue(undefined);
        const onSubmitted = vi.fn();
        const onClose = vi.fn();
        const bridge = fakeBridge();
        renderScreen(serverWith({}, DISPLAY_TASK), { onSubmitted, onClose, bridge });

        expect((await screen.findByTestId("display")).textContent).toBe(`${CONTENT_HID}|${DISPLAY_HID}`);
        expect(screen.queryByTestId("form")).toBeNull();
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({
            buttons: [{ key: "submit", label: "OK", primary: true }, { key: "btn1", label: "Later" }],
            busy: false,
        }));
        // The page draws no buttons of its own while the task is open — not even a close: leaving
        // (the shell's Done or back) never acknowledges, the task stays open.
        expect(screen.queryAllByRole("button")).toHaveLength(0);
        expect(submitWorkflowTask).not.toHaveBeenCalled();

        pressButton(bridge, "btn1");

        await screen.findByText("The task has been completed.");
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "btn1");
        expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ key: "btn1" }));
        expect(onClose).not.toHaveBeenCalled();
        // Completed: the bar goes away and the screen offers its inline close.
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({ buttons: [], busy: false }));
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    });

    it("labels the standard acknowledge button OK when the task stores none", async () => {
        const task: IWorkflowTaskWire = { ...DISPLAY_TASK, buttons: undefined, displayTarget: { contentId: CONTENT_HID } };
        const bridge = fakeBridge();
        renderScreen(serverWith({}, task), { bridge });

        expect((await screen.findByTestId("display")).textContent).toBe(`${CONTENT_HID}|-`);
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons).toEqual([{ key: "submit", label: "OK", primary: true }]));
    });

    it("reports a display task without a record instead of rendering a form", async () => {
        const task: IWorkflowTaskWire = { ...DISPLAY_TASK, displayTarget: undefined };
        const bridge = fakeBridge();
        renderScreen(serverWith({}, task), { bridge });

        await screen.findByText("The task names no record to show");
        expect(screen.queryByTestId("form")).toBeNull();
        expect(screen.queryByTestId("display")).toBeNull();
        // Nothing to acknowledge: no bar, only the inline close.
        expect(taskBars(bridge)).toEqual([]);
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    });

    it("shows a scanner-presented form task as its normal form", async () => {
        submitWorkflowTask.mockReset();
        submitWorkflowTask.mockResolvedValue(undefined);
        const task: IWorkflowTaskWire = {
            ...TASK,
            title: "Scan the pallet",
            kind: "form",
            presentation: { renderer: "scanner", field: "code", options: { formatField: "format" } },
            buttons: [{ key: "submit", submit: true }, { key: "btn1", submit: false, label: "No code" }],
        };
        const bridge = fakeBridge();
        renderScreen(serverWith({}, task), { bridge });

        await screen.findByTestId("form");
        expect(screen.queryByTestId("display")).toBeNull();
        expect(screen.queryByText("The task form cannot be rendered")).toBeNull();
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons).toEqual([
            { key: "submit", label: "Save", primary: true },
            { key: "btn1", label: "No code" },
        ]));

        pressButton(bridge, "btn1");

        await screen.findByText("The task has been completed.");
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "btn1");
    });

    it("hands a form task's buttons to the shell and submits the form on its press", async () => {
        submitWorkflowTask.mockReset();
        formProbe.valid = true;
        let finish: () => void = () => undefined;
        submitWorkflowTask.mockImplementation(() => new Promise<void>((resolve) => {
            finish = resolve;
        }));
        const onSubmitted = vi.fn();
        const bridge = fakeBridge();
        const task: IWorkflowTaskWire = {
            ...TASK,
            buttons: [
                { key: "submit", submit: true, label: "Book", color: "success", icon: "check" },
                { key: "later", submit: true, label: "Park", color: "not-a-colour", icon: "Not An Icon" },
            ],
        };
        renderScreen(serverWith({}, task), { bridge, onSubmitted });

        await screen.findByTestId("form");
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({
            buttons: [
                { key: "submit", label: "Book", color: "success", icon: "check", primary: true },
                { key: "later", label: "Park" },
            ],
            busy: false,
        }));
        expect(screen.queryAllByRole("button")).toHaveLength(0);

        // A key the bar does not show is ignored.
        pressButton(bridge, "unknown");
        expect(submitWorkflowTask).not.toHaveBeenCalled();

        pressButton(bridge, "later");
        await waitFor(() => expect(lastTaskBar(bridge)?.busy).toBe(true));
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, formProbe.values, "later");
        // Busy: a second press does not submit again.
        pressButton(bridge, "submit");
        expect(submitWorkflowTask).toHaveBeenCalledTimes(1);

        await act(async () => {
            finish();
        });
        await screen.findByText("The task has been completed.");
        expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ key: "later" }));
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({ buttons: [], busy: false }));
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    });

    it("keeps the form validation on a press from the shell", async () => {
        submitWorkflowTask.mockReset();
        formProbe.valid = false;
        const bridge = fakeBridge();
        renderScreen(serverWith({}, TASK), { bridge });

        await screen.findByTestId("form");
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons).toEqual([{ key: "submit", label: "Save", primary: true }]));

        pressButton(bridge, "submit");

        // No field is marked invalid in the probe: the save is reported as blocked.
        await screen.findByText("The form cannot be saved because of a value this form does not show.");
        expect(submitWorkflowTask).not.toHaveBeenCalled();
        expect(lastTaskBar(bridge)).toEqual({ buttons: [{ key: "submit", label: "Save", primary: true }], busy: false });
        formProbe.valid = true;
    });

    it("removes the bar when the screen unmounts", async () => {
        const bridge = fakeBridge();
        const view = renderScreen(serverWith({}, TASK), { bridge });

        await screen.findByTestId("form");
        await waitFor(() => expect(taskBars(bridge)).toHaveLength(1));
        view.unmount();

        expect(lastTaskBar(bridge)).toEqual({ buttons: [], busy: false });
    });

    it("shows no bar for a task that is no longer open, only the inline close", async () => {
        const onClose = vi.fn();
        const bridge = fakeBridge();
        const view = renderScreen(serverWith({}, { ...TASK, status: "done" }), { bridge, onClose });

        await screen.findByText("This task has already been completed or withdrawn");
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(onClose).toHaveBeenCalled();
        view.unmount();
        expect(taskBars(bridge)).toEqual([]);
    });

    it("pads the content by the inset the shell's bar covers", async () => {
        const bridge = fakeBridge();
        const view = renderScreen(serverWith({}, TASK), { bridge });

        await screen.findByTestId("form");
        // The providers render no DOM: the screen's frame is the container's first element.
        const frame = view.container.firstElementChild;
        if (!(frame instanceof HTMLElement)) throw new Error("no screen frame");
        // jsdom cannot compute the nested calc/max/env padding, so the test reads the inset variable
        // the padding is built from.
        expect(frame.style.getPropertyValue("--task-bar-inset")).toBe("0px");

        bridge.emit({ v: 1, type: "viewport", session: "s", bottomInset: 132 });

        await waitFor(() => expect(frame.style.getPropertyValue("--task-bar-inset")).toBe("132px"));
    });

    it("blurs the focused field before a press, so a value committed on blur is submitted", async () => {
        submitWorkflowTask.mockReset();
        submitWorkflowTask.mockResolvedValue(undefined);
        formProbe.valid = true;
        const initialValues = formProbe.values;
        formProbe.commitOnBlur = { _hid: "", amount: 6 };
        const bridge = fakeBridge();
        renderScreen(serverWith({}, TASK), { bridge });

        const field = await screen.findByTestId("field");
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons).toHaveLength(1));
        act(() => field.focus());
        expect(document.activeElement).toBe(field);

        pressButton(bridge, "submit");

        await waitFor(() => expect(submitWorkflowTask).toHaveBeenCalledTimes(1));
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, expect.objectContaining({ amount: 6 }), "submit");
        expect(document.activeElement).not.toBe(field);
        formProbe.commitOnBlur = undefined;
        formProbe.values = initialValues;
    });

    it("removes the bar and ignores presses while a page overlay is open, keeping the padding", async () => {
        submitWorkflowTask.mockReset();
        submitWorkflowTask.mockResolvedValue(undefined);
        const bridge = fakeBridge();
        const view = renderScreen(serverWith({}, TASK), { bridge });

        await screen.findByTestId("form");
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons).toHaveLength(1));
        const frame = view.container.firstElementChild;
        if (!(frame instanceof HTMLElement)) throw new Error("no screen frame");
        bridge.emit({ v: 1, type: "viewport", session: "s", bottomInset: 132 });
        await waitFor(() => expect(frame.style.getPropertyValue("--task-bar-inset")).toBe("132px"));

        // A dialog (record modal, ModalRoot) portalled into <body>.
        const overlay = document.createElement("div");
        overlay.className = "MuiModal-root MuiDialog-root";
        act(() => {
            document.body.appendChild(overlay);
        });
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({ buttons: [], busy: false }));
        // The shell's bar is gone and reports 0: the page behind the overlay keeps its padding.
        bridge.emit({ v: 1, type: "viewport", session: "s", bottomInset: 0 });
        pressButton(bridge, "submit");
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(submitWorkflowTask).not.toHaveBeenCalled();
        expect(frame.style.getPropertyValue("--task-bar-inset")).toBe("132px");

        act(() => {
            overlay.remove();
        });
        await waitFor(() => expect(lastTaskBar(bridge)).toEqual({ buttons: [{ key: "submit", label: "Save", primary: true }], busy: false }));
        // A tooltip is no overlay.
        const tooltip = document.createElement("div");
        tooltip.className = "MuiPopper-root MuiTooltip-popper";
        act(() => {
            document.body.appendChild(tooltip);
        });
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(lastTaskBar(bridge)?.buttons).toHaveLength(1);
        tooltip.remove();
    });

    it("scrolls the focused field above the bar", async () => {
        const bridge = fakeBridge();
        renderScreen(serverWith({}, TASK), { bridge });

        const field = await screen.findByTestId("field");
        const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
        // Its bottom sits 10 px above the visible bottom — under a 100 px bar.
        vi.spyOn(field, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: window.innerHeight - 50, width: 100, height: 40 }));
        act(() => field.focus());
        bridge.emit({ v: 1, type: "viewport", session: "s", bottomInset: 100 });

        await waitFor(() => expect(scrollBy).toHaveBeenCalledWith({ top: 102 }));
        expect(document.documentElement.style.scrollPaddingBottom).toBe("100px");
        act(() => field.blur());
        scrollBy.mockRestore();
    });

    it("shows the file area of a task that only takes files and submits it without values", async () => {
        submitWorkflowTask.mockReset();
        submitWorkflowTask.mockResolvedValue(undefined);
        const bridge = fakeBridge();
        const onSubmitted = vi.fn();
        const photoTask: IWorkflowTaskWire = {
            ...TASK,
            formSchema: undefined,
            kind: "form",
            fileIntake: { minFiles: 0, maxFiles: 2, maxBytes: 1024, contentTypes: ["image/jpeg"] },
            presentation: { renderer: "camera", options: { allowGallery: false, maxLongEdge: 2560 } },
            files: [{ file: "f1", filename: "damage.jpg", contentType: "image/jpeg", size: 5, uploadedBy: "Content__system__users.1", at: "2026-10-26T10:00:00.000Z" }],
            buttons: [{ key: "submit", submit: true, label: "Done" }],
        };
        renderScreen(serverWith({}, photoTask), { bridge, onSubmitted });

        expect((await screen.findByAltText("damage.jpg")).getAttribute("src")).toBe(`/files/${TASK_HID}/f1`);
        expect(screen.queryByTestId("form")).toBeNull();
        expect(screen.queryByText("The task form cannot be rendered")).toBeNull();
        expect((document.querySelector('input[type="file"]') as HTMLInputElement).getAttribute("capture")).toBe("environment");
        await waitFor(() => expect(lastTaskBar(bridge)?.buttons.map((button) => button.key)).toEqual(["submit"]));

        pressButton(bridge, "submit");

        await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "submit");
    });
});
