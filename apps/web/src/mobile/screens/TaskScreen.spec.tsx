import type { QueryFunctionContext } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import type { IWorkflowTaskWire } from "herp-types";
import { describe, it, expect, vi } from "vitest";
import { useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import Axios, { AxiosError } from "axios";

/**
 * @file Unit tests of the task screen: a failed refetch keeps the form with a warning, a 404 ends
 * the screen on refetch and on first load.
 */

// The mounted task form: counts mounts and unmounts — an unmount loses the unsaved values.
const formLife = { mounts: 0, unmounts: 0 };
vi.mock("../../components/forms/Form", () => ({
    default: function FormProbe() {
        useEffect(() => {
            formLife.mounts += 1;
            return () => {
                formLife.unmounts += 1;
            };
        }, []);
        return <div data-testid="form" />;
    },
}));
vi.mock("../../utils/socket/useSystemEvents", () => ({ default: () => undefined }));
vi.mock("../../components/workflowTasks/workflowTaskForm", () => ({
    workflowTaskFormConfig: () => ({ schema: {} }),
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

/** Answers the task route with the task until `failWith` holds an error. */
function serverWith(state: { failWith?: unknown }) {
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        if (path !== `/workflows/tasks/${TASK_HID}`) throw new Error(`unexpected request ${path}`);
        if (state.failWith) throw state.failWith;
        return TASK;
    });
    // Silent logger: the failures are the scenario, not noise for the test output.
    const quiet = () => undefined;
    return new QueryClient({ defaultOptions: { queries: { queryFn, retryDelay: 0 } }, logger: { log: quiet, warn: quiet, error: quiet } });
}

function renderScreen(client: QueryClient) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <TranslationProvider enabled={false}>
                    <TaskScreen
                        taskHid={TASK_HID}
                        closeRef={{ current: null }}
                        onLoaded={vi.fn()}
                        onSubmitted={vi.fn()}
                        onClose={vi.fn()}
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
});
