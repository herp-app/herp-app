import type { IApp, IAppReviewData } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import AppUpdateWizard from "./AppUpdateWizard";

/**
 * @file Spec of the steps of the update wizard of an app: the version step with its check, the
 * review step with its warning and a review that cannot be read, which Back and Next ask again, and
 * the run with its result. Once the run ended, the review is not read again.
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

vi.mock("./AppInstallProgress", () => ({ default: () => <div>Progress</div> }));
vi.mock("./AppInstallReview", () => ({ default: () => <div>Review loaded</div> }));

const APP_ID = "App.6af985b88aca89115f880039";
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, installedVersion: "1.0.0", managed: true,
};
const REVIEW = { configurations: [], migrations: [], permissions: [] } as unknown as IAppReviewData;

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });
const refuse = (message: string): AxiosError =>
    new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond({ message }, 400));

const posts: Array<string> = [];
const reviewReads: Array<string> = [];
/** The version that waits, as the server knows it. */
let waiting: string | undefined;
/** The version a check finds. */
let found: string | undefined;
let checkRefusal: string | undefined;
let reviewRefusal: string | undefined;
let updateRefusal: string | undefined;

beforeEach(() => {
    posts.length = 0;
    reviewReads.length = 0;
    waiting = undefined;
    found = undefined;
    checkRefusal = undefined;
    reviewRefusal = undefined;
    updateRefusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith("/update/review")) {
            reviewReads.push(url);
            if (reviewRefusal) {
                throw refuse(reviewRefusal);
            }
            return respond(REVIEW);
        }
        if (url.endsWith("/update")) {
            return respond(waiting ? { version: waiting } : { pending: false });
        }
        return respond({});
    }) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url.slice(url.indexOf("/apps/")));
        if (url.endsWith("/update/check")) {
            if (checkRefusal) {
                throw refuse(checkRefusal);
            }
            waiting = found;
            return respond({});
        }
        if (updateRefusal) {
            throw refuse(updateRefusal);
        }
        return respond({ updated: true, version: waiting });
    }) as unknown as typeof Axios.post);
});

const defaultOptions = queryClient.getDefaultOptions();

afterEach(() => {
    queryClient.setDefaultOptions(defaultOptions);
    queryClient.clear();
    vi.restoreAllMocks();
});

const openWizard = (app: IApp = APP, onUpdated?: () => void) => {
    render(
        <QueryClientProvider client={queryClient}>
            <AppUpdateWizard appId={APP_ID} app={app} onUpdated={onUpdated} />
        </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
};

const button = (name: string): HTMLButtonElement => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("AppUpdateWizard flow", () => {
    it("shows the installed version and no way on while no version waits", async () => {
        openWizard();

        expect(screen.getByRole("dialog", { name: "Update app" })).toBeTruthy();
        expect(screen.getByText("1.0.0")).toBeTruthy();
        expect(await screen.findByText(/^No newer version is waiting\. Checking fetches/)).toBeTruthy();
        expect(button("Next").disabled).toBe(true);
    });

    it("has no check for an app herp does not run", async () => {
        openWizard({ ...APP, managed: false });

        expect(await screen.findByText(/^No newer version is waiting\. This app is not run by herp/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Check for a new version" })).toBeNull();
    });

    it("checks for a new version and shows the one it found", async () => {
        found = "1.1.0";
        openWizard();
        await screen.findByText(/^No newer version is waiting/);

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("1.1.0")).toBeTruthy();
        expect(posts).toEqual([`/apps/${APP_ID}/update/check`]);
        expect(button("Next").disabled).toBe(false);
    });

    it("says that there is nothing to update when the check finds no new version", async () => {
        openWizard();
        await screen.findByText(/^No newer version is waiting/);

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("The image is the version you already have — there is nothing to update.")).toBeTruthy();
        expect(button("Next").disabled).toBe(true);
    });

    it("shows the reason of a check that failed", async () => {
        checkRefusal = "The registry does not answer.";
        openWizard();
        await screen.findByText(/^No newer version is waiting/);

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("The registry does not answer.")).toBeTruthy();
    });

    it("reads the review again after a check, because another version may wait now", async () => {
        waiting = "1.1.0";
        found = "1.2.0";
        openWizard();
        await screen.findByText("1.1.0");
        fireEvent.click(button("Next"));
        await screen.findByText("Review loaded");
        expect(reviewReads).toHaveLength(1);

        fireEvent.click(button("Back"));
        fireEvent.click(button("Check for a new version"));
        await screen.findByText("1.2.0");
        fireEvent.click(button("Next"));

        await waitFor(() => expect(reviewReads).toHaveLength(2));
    });

    it("warns before the review and shows why a review could not be read", async () => {
        waiting = "1.1.0";
        reviewRefusal = "The package has no manifest.";
        // A failed read is tried again a few times with a pause. The spec does not wait for that.
        queryClient.setDefaultOptions({ queries: { ...defaultOptions.queries, retry: false } });
        openWizard();
        await screen.findByText("1.1.0");

        fireEvent.click(button("Next"));

        expect(screen.getByText(/^An update cannot be undone\./)).toBeTruthy();
        expect(await screen.findByText(/The new version could not be read\.\s+The package has no manifest\./)).toBeTruthy();
        expect(button("Run update").disabled).toBe(true);
    });

    it("asks a refused review again when the operator goes Back and Next, so an app fixed meanwhile can be updated", async () => {
        waiting = "1.1.0";
        reviewRefusal = "The package has no manifest.";
        openWizard();
        await screen.findByText("1.1.0");
        fireEvent.click(button("Next"));
        expect(await screen.findByText(/The new version could not be read\.\s+The package has no manifest\./)).toBeTruthy();
        expect(reviewReads).toHaveLength(1);

        // The app was fixed while the dialog stayed open.
        reviewRefusal = undefined;
        fireEvent.click(button("Back"));
        fireEvent.click(button("Next"));

        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(reviewReads).toHaveLength(2);
        expect(screen.queryByText(/could not be read/)).toBeNull();
        expect(button("Run update").disabled).toBe(false);
    });

    it("reads no review after an update that ran", async () => {
        waiting = "1.1.0";
        openWizard();
        await screen.findByText("1.1.0");
        fireEvent.click(button("Next"));
        await screen.findByText("Review loaded");
        expect(reviewReads).toHaveLength(1);

        fireEvent.click(button("Run update"));
        expect(await screen.findByText(/App updated to version\s+1\.1\.0/)).toBeTruthy();
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));

        expect(reviewReads).toHaveLength(1);
    });

    it("runs the update, says the new version and tells its host when it closes", async () => {
        waiting = "1.1.0";
        const onUpdated = vi.fn<() => void>();
        openWizard(APP, onUpdated);
        await screen.findByText("1.1.0");
        fireEvent.click(button("Next"));
        await screen.findByText("Review loaded");

        fireEvent.click(button("Run update"));

        expect(await screen.findByText(/App updated to version\s+1\.1\.0/)).toBeTruthy();
        expect(screen.getByText("Progress")).toBeTruthy();
        expect(posts).toEqual([`/apps/${APP_ID}/update`]);
        expect(onUpdated).not.toHaveBeenCalled();

        fireEvent.click(button("Done"));

        expect(screen.queryByRole("dialog", { name: "Update app" })).toBeNull();
        expect(onUpdated).toHaveBeenCalledTimes(1);
    });

    it("shows the reason of an update that failed and goes back to the review", async () => {
        waiting = "1.1.0";
        updateRefusal = "The migration failed.";
        const onUpdated = vi.fn<() => void>();
        openWizard(APP, onUpdated);
        await screen.findByText("1.1.0");
        fireEvent.click(button("Next"));
        await screen.findByText("Review loaded");

        fireEvent.click(button("Run update"));

        expect(await screen.findByText("The migration failed.")).toBeTruthy();
        fireEvent.click(button("Back"));
        expect(screen.getByText("Review loaded")).toBeTruthy();

        fireEvent.click(button("Back"));
        // The reason stays on the version step until the next check or run.
        expect(screen.getByText("The migration failed.")).toBeTruthy();
        expect(onUpdated).not.toHaveBeenCalled();
    });
});
