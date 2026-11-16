import type { IApp, IAppTask } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import AppManageTaskRunner from "./AppManageTaskRunner";

/**
 * @file Spec of the tasks card on the page of an app. It lists the tasks of the app. "Run" starts
 * a task with a POST and opens the dialog with its output. A task with a confirm text asks first.
 * A start that fails shows its reason as the output. A task that still runs shows its progress
 * and has no "Run" button.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

const APP_ID = "App.6af985b88aca89115f880039";
const SYNC: IAppTask = { name: "sync", title: "Sync articles", path: "/task/sync" };
const WIPE: IAppTask = { name: "wipe", title: "Wipe cache", path: "/task/wipe", confirmDialogText: "This removes the cache.", confirmDialogButtonText: "Wipe" };

const appWith = (tasks: Array<IAppTask>): IApp => ({
    _hid: APP_ID, type: "app", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, endpoints: tasks.map((task) => ({ task })),
} as IApp);

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const posts: Array<string> = [];
let stored: unknown;
let started: unknown;
let refusal: unknown;

beforeEach(() => {
    posts.length = 0;
    stored = "";
    started = { data: { imported: 3 }, done: true };
    refusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async () => respond(stored)) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url);
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond(refusal, 400));
        }
        return respond(started);
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderCard = (tasks: Array<IAppTask>) => render(
    <QueryClientProvider client={queryClient}>
        <AppManageTaskRunner app={appWith(tasks)} />
    </QueryClientProvider>,
);

describe("AppManageTaskRunner", () => {
    it("says that an app without tasks has none", () => {
        renderCard([]);

        expect(screen.getByText("No tasks available")).toBeTruthy();
    });

    it("starts a task with a POST and shows its output in the dialog", async () => {
        renderCard([SYNC]);
        expect(screen.getByText("Sync articles")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Run" }));

        await waitFor(() => expect(posts).toHaveLength(1));
        expect(posts[0]).toMatch(new RegExp(`/apps/${APP_ID}/task/sync$`));
        expect(screen.getByRole("dialog", { name: "Task Sync articles" })).toBeTruthy();
        expect(await screen.findByText("Task output")).toBeTruthy();
        expect(screen.getByText(/"imported": 3/)).toBeTruthy();
    });

    it("asks before it starts a task with a confirm text", async () => {
        renderCard([WIPE]);

        fireEvent.click(screen.getByRole("button", { name: "Run" }));
        expect(screen.getByText("This removes the cache.")).toBeTruthy();
        expect(posts).toHaveLength(0);

        fireEvent.click(screen.getByRole("button", { name: "Wipe" }));
        await waitFor(() => expect(posts).toHaveLength(1));
        expect(await screen.findByText("Task output")).toBeTruthy();
    });

    it("shows the reason of a start that failed as the output", async () => {
        refusal = { message: "The task runs already." };
        renderCard([SYNC]);

        fireEvent.click(screen.getByRole("button", { name: "Run" }));

        expect(await screen.findByText("\"The task runs already.\"")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Run" })).toBeTruthy();
    });

    it("shows the progress of a task that still runs and has no Run button", async () => {
        stored = { data: "", percentage: 42, done: false };
        renderCard([SYNC]);

        expect(await screen.findByText("42%")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    });

    it("keeps asking for the state after a start that is not done yet", async () => {
        started = { data: "", percentage: 10, done: false };
        renderCard([SYNC]);
        await waitFor(() => expect(Axios.get).toHaveBeenCalledTimes(1));
        stored = { data: "", percentage: 55, done: false };

        fireEvent.click(screen.getByRole("button", { name: "Run" }));

        expect(await screen.findByText("55%")).toBeTruthy();
        expect(screen.getByText("Task is running...")).toBeTruthy();
    });
});
