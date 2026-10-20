import type { IUser, IValues, IWorkflowTaskButton, IWorkflowTaskWire } from "herp-types";
import type { FormActionRef } from "../forms/FormAction";
import type { WorkflowTaskSubmit, WorkflowTaskSubmitOptions } from "./useWorkflowTaskSubmit";
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { AxiosError, AxiosHeaders } from "axios";
import { userAtom } from "../user/UserContext";

/**
 * @file Unit tests of useWorkflowTaskSubmit: dismiss, acknowledge without a form, submit with the
 * pressed key, server and network errors (landed and not landed), invalid fields, blocked saves,
 * presses while busy, and stable callbacks.
 */

const submitWorkflowTask = vi.fn<(taskHid: string, values: Record<string, unknown>, button?: string) => Promise<void>>();
vi.mock("./workflowTasksApi", () => ({
    submitWorkflowTask: (taskHid: string, values: Record<string, unknown>, button?: string) => submitWorkflowTask(taskHid, values, button),
}));

const { default: useWorkflowTaskSubmit } = await import("./useWorkflowTaskSubmit");

const TASK_HID = "WorkflowTask.65f000000000000000000001";
const USER_HID = "User.65f0000000000000000000aa";
const SUBMIT: IWorkflowTaskButton = { key: "submit", submit: true };
const APPROVE: IWorkflowTaskButton = { key: "approve", label: "Approve", submit: true };
const DECLINE: IWorkflowTaskButton = { key: "decline", label: "Decline", submit: false };
const BUTTONS = [SUBMIT, APPROVE, DECLINE];

const user: IUser = { _hid: USER_HID, username: "u", realName: "U", email: "u@example.com", language: "en", password: "", roles: [] };

function task(partial: Partial<IWorkflowTaskWire>): IWorkflowTaskWire {
    return { _hid: TASK_HID, title: "Task", formSchema: {}, assigneeRole: "Role.65f0000000000000000000bb", status: "open", jobId: "j", nodeId: "n", ...partial };
}

function networkError(): AxiosError {
    return new AxiosError("Network Error", AxiosError.ERR_NETWORK);
}

function serverError(message: string): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError("Request failed", AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status: 400, statusText: "Bad Request", headers: {}, config, data: { error: message },
    });
}

type Fetched = { current: IWorkflowTaskWire | Error };

function setup(options: Partial<WorkflowTaskSubmitOptions> = {}, fetched: Fetched = { current: task({}) }) {
    const queryFn = vi.fn(async () => {
        if (fetched.current instanceof Error) throw fetched.current;
        return fetched.current;
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    const store = createStore();
    store.set(userAtom, user);
    const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Provider, { store }, children));
    const onSuccess = vi.fn<(button: IWorkflowTaskButton) => void>();
    const onInvalid = vi.fn<(element: HTMLElement) => void>();
    const hook = renderHook(
        (props: Partial<WorkflowTaskSubmitOptions>) => useWorkflowTaskSubmit({ taskHid: TASK_HID, buttons: BUTTONS, onSuccess, onInvalid, ...props }),
        { wrapper, initialProps: options },
    );
    return { hook, onSuccess, onInvalid, queryFn };
}

/** A stand-in for the form's imperative handle: validation passes (delivering `values`) or fails. */
function attachForm(result: { current: WorkflowTaskSubmit }, outcome: { valid: true; values: IValues } | { valid: false; markInvalid?: HTMLElement }) {
    const saved = vi.fn((callback?: (success: boolean) => void) => {
        if (outcome.valid) {
            const dispatch = () => undefined;
            void result.current.onSubmit(outcome.values, dispatch).then(() => callback?.(true), () => callback?.(false));
            return;
        }
        if (outcome.markInvalid) outcome.markInvalid.setAttribute("aria-invalid", "true");
        callback?.(false);
    });
    const form: FormActionRef = { saved, validate: vi.fn(), validateSync: () => [], hasUserEdits: () => false };
    result.current.actionRef.current = form;
    return saved;
}

beforeEach(() => {
    submitWorkflowTask.mockReset();
    submitWorkflowTask.mockResolvedValue(undefined);
});

afterEach(() => {
    document.body.innerHTML = "";
});

describe("useWorkflowTaskSubmit", () => {
    it("completes a dismiss button without values and without validation", async () => {
        const { hook, onSuccess } = setup();
        const saved = attachForm(hook.result, { valid: true, values: { _hid: "" } });

        act(() => hook.result.current.press(DECLINE));
        expect(hook.result.current.busy).toBe(true);

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(saved).not.toHaveBeenCalled();
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "decline");
        expect(onSuccess).toHaveBeenCalledWith(DECLINE);
    });

    it("acknowledges a task without a form: every button completes without values", async () => {
        const { hook, onSuccess } = setup({ withoutForm: true });

        // No form is mounted: a submitting button must not wait for one.
        act(() => hook.result.current.press(APPROVE));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, {}, "approve");
        expect(onSuccess).toHaveBeenCalledWith(APPROVE);
    });

    it("delivers the validated values with the pressed button's key", async () => {
        const { hook, onSuccess } = setup();
        const saved = attachForm(hook.result, { valid: true, values: { _hid: "", note: "ok" } });

        act(() => hook.result.current.press(APPROVE));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(saved).toHaveBeenCalledTimes(1);
        expect(submitWorkflowTask).toHaveBeenCalledWith(TASK_HID, { _hid: "", note: "ok" }, "approve");
        expect(onSuccess).toHaveBeenCalledWith(APPROVE);
        expect(hook.result.current.error).toBeUndefined();
        expect(hook.result.current.blocked).toBe(false);
    });

    it("reports a refused submit as error and does not succeed", async () => {
        submitWorkflowTask.mockRejectedValue(serverError("Workflow task is not open"));
        const { hook, onSuccess, queryFn } = setup();
        attachForm(hook.result, { valid: true, values: { _hid: "" } });

        act(() => hook.result.current.press(SUBMIT));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(hook.result.current.error).toBe("Workflow task is not open");
        expect(hook.result.current.blocked).toBe(false);
        expect(onSuccess).not.toHaveBeenCalled();
        // Only a network failure refetches the task.
        expect(queryFn).not.toHaveBeenCalled();
    });

    it("counts a network failure as success when the refetched task is done by this user", async () => {
        submitWorkflowTask.mockRejectedValue(networkError());
        const { hook, onSuccess, queryFn } = setup({}, { current: task({ status: "done", submittedBy: USER_HID }) });

        act(() => hook.result.current.press(DECLINE));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(queryFn).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalledWith(DECLINE);
        expect(hook.result.current.error).toBeUndefined();
    });

    it("keeps a network failure an error when the task was completed by someone else or is still open", async () => {
        submitWorkflowTask.mockRejectedValue(networkError());
        const fetched: Fetched = { current: task({ status: "done", submittedBy: "User.65f0000000000000000000cc" }) };
        const { hook, onSuccess } = setup({}, fetched);

        act(() => hook.result.current.press(DECLINE));
        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(hook.result.current.error).toBe("Network Error");

        fetched.current = task({ status: "open" });
        act(() => hook.result.current.press(DECLINE));
        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(hook.result.current.error).toBe("Network Error");

        fetched.current = new Error("offline");
        act(() => hook.result.current.press(DECLINE));
        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(hook.result.current.error).toBe("Network Error");
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it("hands the first invalid field to onInvalid when validation fails visibly", async () => {
        const container = document.createElement("div");
        const input = document.createElement("input");
        container.appendChild(input);
        document.body.appendChild(container);
        const containerRef = { current: container };
        const { hook, onInvalid, onSuccess } = setup({ containerRef });
        attachForm(hook.result, { valid: false, markInvalid: input });

        act(() => hook.result.current.press(SUBMIT));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(onInvalid).toHaveBeenCalledWith(input);
        expect(hook.result.current.blocked).toBe(false);
        expect(submitWorkflowTask).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it("reports blocked when validation fails without any visibly invalid field", async () => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        // An invalid field OUTSIDE the container (another form on the page) does not count.
        const elsewhere = document.createElement("input");
        elsewhere.setAttribute("aria-invalid", "true");
        document.body.appendChild(elsewhere);
        const { hook, onInvalid } = setup({ containerRef: { current: container } });
        attachForm(hook.result, { valid: false });

        act(() => hook.result.current.press(SUBMIT));

        await waitFor(() => expect(hook.result.current.busy).toBe(false));
        expect(hook.result.current.blocked).toBe(true);
        expect(onInvalid).not.toHaveBeenCalled();
        expect(submitWorkflowTask).not.toHaveBeenCalled();

        act(() => hook.result.current.reset());
        expect(hook.result.current.blocked).toBe(false);
    });

    it("ignores presses while busy and without a task", async () => {
        let release: () => void = () => undefined;
        submitWorkflowTask.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
        const { hook } = setup();

        act(() => hook.result.current.press(DECLINE));
        act(() => hook.result.current.press(DECLINE));
        expect(submitWorkflowTask).toHaveBeenCalledTimes(1);
        await act(async () => release());
        await waitFor(() => expect(hook.result.current.busy).toBe(false));

        hook.rerender({ taskHid: undefined });
        act(() => hook.result.current.press(DECLINE));
        expect(submitWorkflowTask).toHaveBeenCalledTimes(1);
        expect(hook.result.current.busy).toBe(false);
    });

    it("returns stable callbacks across renders", () => {
        const { hook } = setup();
        const first = hook.result.current;
        hook.rerender({ buttons: [SUBMIT], onSuccess: () => undefined });
        expect(hook.result.current.press).toBe(first.press);
        expect(hook.result.current.onSubmit).toBe(first.onSubmit);
        expect(hook.result.current.reset).toBe(first.reset);
        expect(hook.result.current.actionRef).toBe(first.actionRef);
    });
});
