import type { IMenu } from "herp-types";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError, AxiosHeaders } from "axios";

/**
 * @file Unit tests of useWorkflowMenuTrigger's refused start: the tooltip names the server's
 * refusal translated by the system-log interceptor's rule (as the log bar shows it), a validation
 * refusal by its errorText, a network error by its own message. And of useWorkflowTrigger, the same
 * logic without a menu: a workflow and a trigger key start the same way (the list of workflow
 * actions of a record has no menus).
 */

const REFUSAL = "A previous run for this record left records behind that were not undone. "
    + "An administrator must check them and resolve that run before the workflow can run again.";
const DE: Record<string, string> = {
    Failed: "Fehlgeschlagen",
    [REFUSAL]: "Ein früherer Lauf für diesen Datensatz hat Datensätze hinterlassen, die nicht rückgängig gemacht wurden.",
    "Value is required": "Wert ist erforderlich",
    "Network Error": "Netzwerkfehler",
};
const translate = (text: string): string => DE[text] ?? text;

const registerFiredJob = vi.fn<(jobId: string) => void>();
vi.mock("../translation/Translation", () => ({ useT: () => translate }));
vi.mock("../../utils/useConfiguration", () => ({ default: () => ({ data: { disabled: false }, error: null }) }));
vi.mock("../../app/dataContext/useDataContextResolver", () => ({ default: () => ({ resolved: {} }) }));
vi.mock("../../utils/useSharedDocument", () => ({ useSharedDocument: () => ({ document: undefined }) }));
vi.mock("../workflowTasks/useRegisterFiredJob", () => ({ default: () => registerFiredJob }));

const { default: useWorkflowMenuTrigger, useWorkflowTrigger, workflowTriggerInfoPathOf } = await import("./useWorkflowMenuTrigger");

const WORKFLOW = "Workflow.6adf1a66497a12afaf54f623";
const RECORD = "Content__ordermanagement__order.6adf1a6661d3580aa5a47479";
const menu: IMenu = {
    _hid: "Menu.6adf1a66e8e04c97bbffc4ac", type: "menu", bundle: "ordermanagement", name: "convert", label: "Convert",
    action: { _hid: "", workflow: { _hid: "", workflow: WORKFLOW } },
};

function refused(status: number, data: Record<string, unknown>): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status, statusText: "", headers: {}, config, data,
    });
}

async function startRefused(error: AxiosError) {
    vi.spyOn(Axios, "post").mockRejectedValue(error);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    const hook = renderHook(() => useWorkflowMenuTrigger(menu, RECORD), { wrapper });
    expect(hook.result.current.disabled).toBe(false);
    act(() => { hook.result.current.start(); });
    await waitFor(() => expect(hook.result.current.status).toBe("failed"));
    return hook.result.current;
}

describe("useWorkflowMenuTrigger", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("names a refused start's server message translated, as the log bar does", async () => {
        const state = await startRefused(refused(409, { message: REFUSAL, category: "data", variant: "error", readableOnUi: true }));
        expect(Axios.post).toHaveBeenCalledWith(`/api/workflows/${WORKFLOW}/trigger`, { source: "menu", contentId: RECORD });
        expect(state.error).toBe(DE[REFUSAL]);
        expect(state.tooltip).toBe(`Fehlgeschlagen: ${DE[REFUSAL]}`);
        expect(registerFiredJob).not.toHaveBeenCalled();
    });

    it("names a validation refusal by its errorText and path", async () => {
        const state = await startRefused(refused(400, { message: "Value is required at data.qty of Schema scan", errorText: "Value is required", path: ["data", "qty"], category: "validation" }));
        expect(state.tooltip).toBe("Fehlgeschlagen: Wert ist erforderlich [data.qty]");
    });

    it("names a network error by its own message, translated", async () => {
        const state = await startRefused(new AxiosError("Network Error", AxiosError.ERR_NETWORK));
        expect(state.tooltip).toBe("Fehlgeschlagen: Netzwerkfehler");
    });
});

describe("useWorkflowTrigger", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, children);

    it("starts a workflow by its hid and trigger key for the record, without any menu", async () => {
        const post = vi.spyOn(Axios, "post").mockResolvedValue({ data: { jobId: "job-1", dropped: false } });
        const hook = renderHook(() => useWorkflowTrigger({ workflow: WORKFLOW, trigger: " offer " }, RECORD), { wrapper });
        expect(hook.result.current.isWorkflowAction).toBe(true);
        expect(hook.result.current.visible).toBe(true);
        expect(hook.result.current.disabled).toBe(false);
        act(() => { hook.result.current.start(); });
        await waitFor(() => expect(registerFiredJob).toHaveBeenCalledWith("job-1"));
        expect(post).toHaveBeenCalledWith(`/api/workflows/${WORKFLOW}/trigger`, { source: "menu", trigger: "offer", contentId: RECORD });
    });

    it("is no workflow action without a target", () => {
        const hook = renderHook(() => useWorkflowTrigger(undefined, RECORD), { wrapper });
        expect(hook.result.current.isWorkflowAction).toBe(false);
        expect(hook.result.current.visible).toBe(false);
    });

    it("asks for the trigger's metadata by workflow, key and record", () => {
        expect(workflowTriggerInfoPathOf({ workflow: WORKFLOW, trigger: "offer" }, RECORD))
            .toBe(`/workflows/${WORKFLOW}/trigger-info?source=menu&trigger=offer&contentId=${encodeURIComponent(RECORD)}`);
        expect(workflowTriggerInfoPathOf({ workflow: WORKFLOW }, undefined)).toBe(`/workflows/${WORKFLOW}/trigger-info?source=menu`);
        expect(workflowTriggerInfoPathOf(undefined, RECORD)).toBeUndefined();
    });
});
