import type { IApp, IAppManifestSidecar, IAppReviewData } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../test/util/test-utils";
import { queryClient } from "../../../utils/queryClient";
import AppUpdateWizard from "./AppUpdateWizard";

/**
 * @file Spec of what the update wizard hands to its review. An update keeps the stored choice of
 * optional sidecars, so for an app herp runs the review gets that choice and says which sidecars
 * will run. For an app herp does not run, the review gets no choice and is told that herp does not
 * run the app.
 */

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

// The wizard takes the client from the initializer, which would mount the whole app.
vi.mock("../../../Initializer", async () => ({ queryClient: (await import("../../../utils/queryClient")).queryClient }));

vi.mock("./AppInstallProgress", () => ({ default: () => null }));
// The review shows what it gets, so the spec can see what the wizard passes.
vi.mock("./AppInstallReview", () => ({
    default: ({ sidecarChoice, managed }: { sidecarChoice?: Record<string, boolean>; managed?: boolean }) => (
        <div>
            <div>Review loaded</div>
            <div data-testid="review-choice">{JSON.stringify(sidecarChoice ?? null)}</div>
            <div data-testid="review-managed">{String(managed)}</div>
        </div>
    ),
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6af985b88aca89115f880039";
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, installedVersion: "1.0.0", sidecars: [SAMBA],
};
const REVIEW = { configurations: [], migrations: [], permissions: [], sidecars: [SAMBA] } as unknown as IAppReviewData;

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

beforeEach(() => {
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith(`/apps/${APP_ID}/update/review`)) {
            return respond(REVIEW);
        }
        if (url.endsWith(`/apps/${APP_ID}/update`)) {
            return respond({ version: "1.1.0" });
        }
        return respond({});
    }) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const openReview = async (app: IApp) => {
    render(
        <QueryClientProvider client={queryClient}>
            <AppUpdateWizard appId={APP_ID} app={app} />
        </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    // Next is enabled once the waiting version is known.
    await screen.findByText("1.1.0");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Review loaded");
};

describe("AppUpdateWizard review", () => {
    it("passes the stored choice of a managed app, because the update keeps it", async () => {
        await openReview({ ...APP, managed: true, sidecarsEnabled: { samba: true } });

        expect(screen.getByTestId("review-choice").textContent).toBe(JSON.stringify({ samba: true }));
        expect(screen.getByTestId("review-managed").textContent).toBe("true");
    });

    it("passes an empty choice when a managed app has none stored, so each sidecar follows its default", async () => {
        await openReview({ ...APP, managed: true });

        expect(screen.getByTestId("review-choice").textContent).toBe("{}");
    });

    it("passes no choice for an app herp does not run", async () => {
        await openReview({ ...APP, sidecarsEnabled: { samba: true } });

        expect(screen.getByTestId("review-choice").textContent).toBe("null");
        expect(screen.getByTestId("review-managed").textContent).toBe("false");
    });
});
