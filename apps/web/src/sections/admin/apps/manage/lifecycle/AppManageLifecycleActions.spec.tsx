import type { IApp } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import AppManageLifecycle from "./AppManageLifecycle";

/**
 * @file Spec of the actions of the lifecycle card: start, stop, restart and redeploy of the
 * container, the redeploy the ports dialog asks for, the public api row, the reapply of the
 * configuration, the uninstall with its confirm dialog and progress window, and the removal of an
 * app that is not installed.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

// Shows whether the progress waits for a run of its own (`since`).
vi.mock("../../wizards/AppInstallProgress", () => ({
    default: ({ since }: { since?: number }) => <div>{since === undefined ? "Progress of any run" : "Progress of this run"}</div>,
}));
vi.mock("./AppManagePorts", () => ({
    default: ({ open, onRedeploy }: { open: boolean; onRedeploy: () => Promise<void> }) => (open
        ? <button onClick={() => { void onRedeploy(); }}>Redeploy from ports</button>
        : null),
    formatPort: () => "",
}));
vi.mock("./AppManagePublicApi", () => ({
    default: ({ open }: { open: boolean }) => (open ? <div>Public api dialog</div> : null),
}));
vi.mock("./AppManageSidecars", () => ({ default: () => null }));

const APP_ID = "App.6af985b88aca89115f880039";
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, managed: true, image: "registry/pdf:1.0.0",
};

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });
const refuse = (message: string): AxiosError =>
    new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond({ message }, 400));

const calls: Array<string> = [];
let containerState: string;
let refusal: string | undefined;

beforeEach(() => {
    calls.length = 0;
    containerState = "running";
    refusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith("/container")) {
            return respond({ state: containerState });
        }
        if (url.endsWith("/ports")) {
            return respond({ ingress: [{ port: 445, label: "File share" }], published: [] });
        }
        return respond({});
    }) as unknown as typeof Axios.get);
    const change = (method: string) => (async (url: string) => {
        calls.push(`${method} ${url.slice(url.indexOf("/apps/"))}`);
        if (refusal) {
            throw refuse(refusal);
        }
        return respond({});
    });
    vi.spyOn(Axios, "post").mockImplementation(change("POST") as unknown as typeof Axios.post);
    vi.spyOn(Axios, "delete").mockImplementation(change("DELETE") as unknown as typeof Axios.delete);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderCard = (app: IApp, onChanged: () => void = () => undefined) => render(
    <QueryClientProvider client={queryClient}>
        <AppManageLifecycle app={app} onChanged={onChanged} />
    </QueryClientProvider>,
);

const button = (name: string): HTMLButtonElement => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("AppManageLifecycle actions", () => {
    it("shows the live state of the container and offers only the actions that fit it", async () => {
        renderCard(APP);

        expect(await screen.findByText("running")).toBeTruthy();
        expect(screen.getByText("registry/pdf:1.0.0")).toBeTruthy();
        expect(button("Start").disabled).toBe(true);
        expect(button("Stop").disabled).toBe(false);
        expect(button("Restart").disabled).toBe(false);
        expect(button("Redeploy").disabled).toBe(false);
    });

    it("posts a container action and tells the page", async () => {
        containerState = "exited";
        const onChanged = vi.fn<() => void>();
        renderCard(APP, onChanged);
        await screen.findByText("exited");
        expect(button("Stop").disabled).toBe(true);

        fireEvent.click(button("Start"));

        await waitFor(() => expect(calls).toEqual([`POST /apps/${APP_ID}/start`]));
        await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    });

    it("shows the reason of a container action that failed", async () => {
        refusal = "The container is gone.";
        const onChanged = vi.fn<() => void>();
        renderCard(APP, onChanged);
        await screen.findByText("running");

        fireEvent.click(button("Restart"));

        expect(await screen.findByText("The container is gone.")).toBeTruthy();
        expect(calls).toEqual([`POST /apps/${APP_ID}/restart`]);
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("redeploys when the ports dialog asks for it", async () => {
        renderCard(APP);

        fireEvent.click(await screen.findByRole("button", { name: "Manage ports" }));
        fireEvent.click(button("Redeploy from ports"));

        await waitFor(() => expect(calls).toEqual([`POST /apps/${APP_ID}/redeploy`]));
    });

    it("has no container part for an app the core does not run", () => {
        renderCard({ ...APP, managed: false });

        expect(screen.queryByText("Container")).toBeNull();
        expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
        expect(button("Reapply configuration")).toBeTruthy();
    });

    it("shows the public api of an app that has a prefix and opens its dialog", () => {
        renderCard({ ...APP, publicApiPrefix: "pdf" });

        expect(screen.getByText("/pdf")).toBeTruthy();
        fireEvent.click(button("Change public API"));
        expect(screen.getByText("Public api dialog")).toBeTruthy();
    });

    it("has no public api row for an app without a prefix", () => {
        renderCard(APP);

        expect(screen.queryByRole("button", { name: "Change public API" })).toBeNull();
    });

    it("reapplies the configuration and says so", async () => {
        renderCard(APP);

        fireEvent.click(button("Reapply configuration"));

        expect(await screen.findByText("The delivered configuration was re-applied.")).toBeTruthy();
        expect(calls).toEqual([`POST /apps/${APP_ID}/reapply-configuration`]);
    });

    it("shows the reason of a reapply that failed", async () => {
        refusal = "The package changed.";
        renderCard(APP);

        fireEvent.click(button("Reapply configuration"));

        expect(await screen.findByText("The package changed.")).toBeTruthy();
        expect(screen.queryByText("The delivered configuration was re-applied.")).toBeNull();
    });

    it("asks before an uninstall, runs it in its own window and tells the page", async () => {
        const onChanged = vi.fn<() => void>();
        renderCard(APP, onChanged);

        fireEvent.click(button("Uninstall app"));
        expect(screen.getByText("Uninstall this app?")).toBeTruthy();
        expect(calls).toEqual([]);

        fireEvent.click(button("Uninstall"));

        const window = await screen.findByRole("dialog", { name: "Uninstall app" });
        expect(await within(window).findByText("The app was uninstalled. Its record stays in the list, ready for a reinstall.")).toBeTruthy();
        expect(within(window).getByText("Progress of this run")).toBeTruthy();
        expect(calls).toEqual([`POST /apps/${APP_ID}/uninstall`]);
        expect(onChanged).toHaveBeenCalledTimes(1);

        fireEvent.click(within(window).getByRole("button", { name: "Close" }));
        expect(screen.queryByRole("dialog", { name: "Uninstall app" })).toBeNull();
    });

    it("shows the reason of a refused uninstall and does not wait for a run", async () => {
        refusal = "An update runs.";
        const onChanged = vi.fn<() => void>();
        renderCard(APP, onChanged);

        fireEvent.click(button("Uninstall app"));
        fireEvent.click(button("Uninstall"));

        const window = await screen.findByRole("dialog", { name: "Uninstall app" });
        expect(await within(window).findByText("An update runs.")).toBeTruthy();
        expect(within(window).getByText("Progress of any run")).toBeTruthy();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("does nothing when the confirm dialog is cancelled", async () => {
        renderCard(APP);

        fireEvent.click(button("Uninstall app"));
        fireEvent.click(button("Cancel"));

        await waitFor(() => expect(screen.queryByText("Uninstall this app?")).toBeNull());
        expect(calls).toEqual([]);
    });

    it("removes an app that is not installed after a confirm", async () => {
        renderCard({ ...APP, installed: false });
        expect(screen.queryByRole("button", { name: "Reapply configuration" })).toBeNull();

        fireEvent.click(button("Remove app"));
        expect(screen.getByText("Remove this app?")).toBeTruthy();
        expect(screen.getByText("The record disappears from the apps list. Nothing else is touched.")).toBeTruthy();
        fireEvent.click(button("Remove"));

        expect(await screen.findByText("The app was removed from the list.")).toBeTruthy();
        expect(calls).toEqual([`DELETE /apps/${APP_ID}`]);
        // The confirm dialog hides the card until it is gone.
        await waitFor(() => expect(button("Remove app").disabled).toBe(true));
    });

    it("shows the reason of a removal that failed", async () => {
        refusal = "The app is installed.";
        renderCard({ ...APP, installed: false });

        fireEvent.click(button("Remove app"));
        fireEvent.click(button("Remove"));

        expect(await screen.findByText("The app is installed.")).toBeTruthy();
        expect(screen.queryByText("The app was removed from the list.")).toBeNull();
    });
});
