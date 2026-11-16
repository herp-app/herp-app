import type { ICoreUpdateReview, ICoreUpdateStatus } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import CoreUpdateWizard from "./CoreUpdateWizard";

/**
 * @file Spec of the update wizard of the herp core: the version step with its check, the review
 * with the migrations of the jump, and the run. The api restarts during the run, so the wizard
 * keeps asking until the new core answers with the new version, or the run failed.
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
vi.mock("../shared/AppReleaseNotes", () => ({ default: () => <div>Release notes</div> }));

// The wizard asks every few seconds whether the new core answers. The spec does not wait that long.
vi.mock("../shared/appQueries", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../shared/appQueries")>()),
    CORE_UPDATE_POLL_INTERVAL: 20,
}));

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });
const refuse = (message: string): AxiosError =>
    new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond({ message }, 400));

const status = (values: Partial<ICoreUpdateStatus>): ICoreUpdateStatus => ({ version: "0.9.0", ...values } as ICoreUpdateStatus);

const REVIEW = {
    version: "0.9.1",
    installedVersion: "0.9.0",
    releaseNotes: [{ version: "0.9.1" }],
    migrations: [{ version: "0.9.1", bundle: "system", label: "Add counters", operations: [{}, {}] }],
} as unknown as ICoreUpdateReview;

const posts: Array<string> = [];
/** What `GET /system/update` answers. Undefined means the api does not answer. */
let live: ICoreUpdateStatus | undefined;
/** What a check finds. */
let found: string | undefined;
let checkRefusal: string | undefined;
let updateRefusal: string | undefined;

beforeEach(() => {
    posts.length = 0;
    live = status({});
    found = undefined;
    checkRefusal = undefined;
    updateRefusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith("/system/update/review")) {
            return respond(REVIEW);
        }
        if (url.endsWith("/system/update")) {
            if (!live) {
                throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
            }
            return respond(live);
        }
        return respond({});
    }) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url.slice(url.indexOf("/system/")));
        if (url.endsWith("/update/check")) {
            if (checkRefusal) {
                throw refuse(checkRefusal);
            }
            live = status({ pending: found ? { version: found } : undefined });
            return respond({});
        }
        if (updateRefusal) {
            throw refuse(updateRefusal);
        }
        return respond({ updating: true, version: "0.9.1" });
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

/** Opens the wizard and waits until it has read the status once. */
const openWizard = async (cardStatus: ICoreUpdateStatus, onUpdated?: () => void) => {
    render(
        <QueryClientProvider client={queryClient}>
            <CoreUpdateWizard status={cardStatus} onUpdated={onUpdated} />
        </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(queryClient.getQueryData(["/system/update"])).toBeDefined());
};

const button = (name: string): HTMLButtonElement => screen.getByRole("button", { name }) as HTMLButtonElement;

/** Opens the wizard with a waiting version and goes to the review. */
const openReview = async (onUpdated?: () => void) => {
    live = status({ pending: { version: "0.9.1" } });
    await openWizard(live, onUpdated);
    fireEvent.click(button("Next"));
    await screen.findByText("Add counters");
};

describe("CoreUpdateWizard", () => {
    it("shows the installed version and no way on while no version waits", async () => {
        await openWizard(status({}));

        expect(screen.getByRole("dialog", { name: "Update herp" })).toBeTruthy();
        expect(screen.getByText("0.9.0")).toBeTruthy();
        expect(screen.getByText(/^No newer version is waiting\. Checking fetches the followed core image/)).toBeTruthy();
        expect(button("Next").disabled).toBe(true);
    });

    it("checks for a new version and shows the one it found", async () => {
        found = "0.9.1";
        await openWizard(status({}));

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("0.9.1")).toBeTruthy();
        expect(posts).toEqual(["/system/update/check"]);
        expect(button("Next").disabled).toBe(false);
    });

    it("says that there is nothing to update when the check finds no new version", async () => {
        await openWizard(status({}));

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("The image is the version you already have — there is nothing to update.")).toBeTruthy();
    });

    it("shows the reason of a check that failed", async () => {
        checkRefusal = "The registry does not answer.";
        await openWizard(status({}));

        fireEvent.click(button("Check for a new version"));

        expect(await screen.findByText("The registry does not answer.")).toBeTruthy();
    });

    it("warns before the review and lists the release notes and the migrations of the jump", async () => {
        await openReview();

        expect(screen.getByText(/^A core update cannot be undone\./)).toBeTruthy();
        expect(screen.getByText("Release notes")).toBeTruthy();
        expect(screen.getByText("Migrations this update will run")).toBeTruthy();
        expect(screen.getByText(/^2\s+operations$/)).toBeTruthy();
        expect(button("Run update").disabled).toBe(false);
    });

    it("waits through the restart and says when the new version answers", async () => {
        const onUpdated = vi.fn<() => void>();
        await openReview(onUpdated);

        live = undefined;
        fireEvent.click(button("Run update"));

        expect(await screen.findByText("herp is restarting — the page reconnects as soon as the new version answers.")).toBeTruthy();
        expect(posts).toEqual(["/system/update"]);
        expect(screen.getByText("Progress")).toBeTruthy();

        live = status({ version: "0.9.1", run: { state: "done" } as ICoreUpdateStatus["run"] });

        expect(await screen.findByText(/herp was updated to version\s+0\.9\.1/)).toBeTruthy();
        expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
        expect(onUpdated).not.toHaveBeenCalled();

        fireEvent.click(button("Close"));

        expect(screen.queryByRole("dialog", { name: "Update herp" })).toBeNull();
        expect(onUpdated).toHaveBeenCalledTimes(1);
    });

    it("does not count a finished run as done while the old version still answers", async () => {
        await openReview();

        live = status({ version: "0.9.0", run: { state: "done" } as ICoreUpdateStatus["run"] });
        fireEvent.click(button("Run update"));
        await waitFor(() => expect(posts).toEqual(["/system/update"]));
        await new Promise((resolve) => setTimeout(resolve, 80));

        expect(screen.queryByText(/herp was updated to version/)).toBeNull();
    });

    it("shows the reason of a run the journal says failed and goes back to the review", async () => {
        await openReview();

        live = status({ run: { state: "failed", error: "A migration failed." } as ICoreUpdateStatus["run"] });
        fireEvent.click(button("Run update"));

        expect(await screen.findByText("A migration failed.")).toBeTruthy();
        fireEvent.click(button("Back"));
        expect(screen.getByText("Add counters")).toBeTruthy();
    });

    it("shows the reason of an update the server refused to start", async () => {
        updateRefusal = "Review the update first.";
        const onUpdated = vi.fn<() => void>();
        await openReview(onUpdated);

        fireEvent.click(button("Run update"));

        expect(await screen.findByText("Review the update first.")).toBeTruthy();
        fireEvent.click(button("Close"));
        expect(onUpdated).not.toHaveBeenCalled();
    });
});
