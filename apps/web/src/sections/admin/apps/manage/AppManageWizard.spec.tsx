import type { IApp } from "herp-types";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import AppManageWizard from "./AppManageWizard";

/**
 * @file Spec of the wizard button in the header of an app's page. A not installed app gets the
 * install wizard, an installed one the update wizard. When the install finishes, the server
 * announces the new state and the page loads the app again, so `installed` flips while the install
 * dialog still shows its result. The install wizard must stay mounted until its dialog is closed,
 * or the success screen with the credentials is lost. `onInstalled` tells the page about an
 * install only when the dialog of a successful install closes. A failed install or a dialog closed
 * before the install ran does not call it. The page uses it to open the right tab.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, onClose, children }: { open: boolean; label: string; onClose?: () => void; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}><button onClick={onClose}>Close dialog</button>{children}</div>
        : null),
}));

vi.mock("../wizards/AppUpdateWizard", () => ({ default: () => <button>Update</button> }));
vi.mock("../wizards/AppInstallProgress", () => ({ default: () => null }));
vi.mock("../wizards/AppInstallReview", () => ({ default: () => <div>Review loaded</div> }));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6af985b88aca89115f880039";
const APP: IApp = { _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0", installed: false };

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const empty: AxiosResponse<unknown> = { data: {}, status: 200, statusText: "", headers: {}, config };

beforeEach(() => {
    vi.spyOn(Axios, "get").mockImplementation((async () => empty) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const page = (app: IApp, onInstalled?: () => void) => (
    <QueryClientProvider client={queryClient}>
        <AppManageWizard app={app} onChanged={() => undefined} onInstalled={onInstalled} />
    </QueryClientProvider>
);

/** Opens the install dialog and runs the install up to its result. */
async function runInstall() {
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Review loaded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run installation" }));
}

describe("AppManageWizard", () => {
    it("offers the install for an app that is not installed, and the update for one that is", () => {
        const { rerender } = render(page(APP));
        expect(screen.getByRole("button", { name: "Install" })).toBeTruthy();

        rerender(page({ ...APP, installed: true }));
        expect(screen.getByRole("button", { name: "Update" })).toBeTruthy();
    });

    it("keeps the install dialog open when installed flips, and shows the update after it closed", () => {
        const { rerender } = render(page(APP));
        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        expect(screen.getByRole("dialog", { name: "Install app" })).toBeTruthy();

        rerender(page({ ...APP, installed: true }));
        expect(screen.getByRole("dialog", { name: "Install app" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Update" })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.queryByRole("dialog", { name: "Install app" })).toBeNull();
        expect(screen.getByRole("button", { name: "Update" })).toBeTruthy();
    });

    it("calls onInstalled once when the dialog of a successful install closes", async () => {
        vi.spyOn(Axios, "post").mockImplementation((async () => empty) as unknown as typeof Axios.post);
        const onInstalled = vi.fn<() => void>();
        render(page(APP, onInstalled));

        await runInstall();
        fireEvent.click(await screen.findByRole("button", { name: "Done" }));
        expect(onInstalled).toHaveBeenCalledTimes(1);
    });

    it("does not call onInstalled when the install failed", async () => {
        vi.spyOn(Axios, "post").mockImplementation((async () => {
            throw new Error("Image not found");
        }) as unknown as typeof Axios.post);
        const onInstalled = vi.fn<() => void>();
        render(page(APP, onInstalled));

        await runInstall();
        expect(await screen.findByText("Image not found")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Install app" })).toBeNull());
        expect(onInstalled).not.toHaveBeenCalled();
    });

    it("does not call onInstalled when the dialog closes before the install ran", () => {
        const onInstalled = vi.fn<() => void>();
        render(page(APP, onInstalled));

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.queryByRole("dialog", { name: "Install app" })).toBeNull();
        expect(onInstalled).not.toHaveBeenCalled();
    });
});
