import type { IApp, IAppManifestSidecar, IAppReviewData } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import { appInstallReviewQueryKey } from "../shared/appQueries";
import AppInstallWizard from "./AppInstallWizard";

/**
 * @file Spec of the install wizard and its cached review. The server stores what the review GET
 * answered and checks the install POST against it, and an uninstall clears that. So the wizard
 * drops a review it still holds every time it opens, and the review step asks the server again.
 * A reinstall in the same session needs this. It also tells its host when its
 * dialog opens and closes. When the app ships optional sidecars, a step between the app and the
 * review asks which of them run, with the real <Form>. The review shows that choice, and the install
 * POST sends it. Without optional sidecars there is no such step and the POST has no body. The
 * review is told whether herp runs the app, so it does not promise sidecars that never start.
 * When the app asks for permissions for the default user role, the review step has a checkbox for
 * them, with the real <Form>, checked by default. The wizard saves later, so it is a checkbox like
 * the sidecars and no switch, and its hint does not speak of switching. Unchecked, the install POST
 * says so. Without such permissions there is no checkbox. A refused review shows the reason the
 * server gives, and Back and Next ask it again. The marketplace can have it open at once, without
 * its own button.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, onClose, children }: { open: boolean; label: string; onClose?: () => void; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}><button onClick={onClose}>Close dialog</button>{children}</div>
        : null),
}));

vi.mock("./AppInstallProgress", () => ({ default: () => null }));
// The review shows the choice it gets, so the spec can see that the choice is part of the review.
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
const APP: IApp = { _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0", installed: false };
const REVIEW = { configurations: [], migrations: [], permissions: [] } as unknown as IAppReviewData;

const GOTENBERG: IAppManifestSidecar = { name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" };
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };
const EXTRA: IAppManifestSidecar = { name: "extra", label: "Extra", image: "extra/extra:1.0", required: false, enabledByDefault: true };

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

let reviewGets = 0;
let review: IAppReviewData;
/** The message of a review the server refuses, as long as it refuses it. */
let reviewRefusal: string | undefined;
const posts: Array<{ url: string; body: unknown }> = [];

beforeEach(() => {
    reviewGets = 0;
    review = REVIEW;
    reviewRefusal = undefined;
    posts.length = 0;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith(`/apps/install/${APP_ID}`)) {
            reviewGets += 1;
            if (reviewRefusal !== undefined) {
                throw new AxiosError("Request failed with status code 400", "ERR_BAD_REQUEST", config, undefined, {
                    ...respond({ message: reviewRefusal, readableOnUi: false }), status: 400, statusText: "Bad Request",
                });
            }
            return respond(review);
        }
        return respond({});
    }) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string, body?: unknown) => {
        posts.push({ url, body });
        return respond({ installed: true, user: "", password: "", apiKey: "", apiSecret: "" });
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderWizard = (onOpenChange?: (open: boolean) => void, app: IApp = APP) => render(
    <QueryClientProvider client={queryClient}>
        <AppInstallWizard appId={APP_ID} app={app} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
);

describe("AppInstallWizard", () => {
    it("drops a cached review when it opens, so the review step asks the server again", async () => {
        // What an install before the uninstall left in the cache.
        queryClient.setQueryData(appInstallReviewQueryKey(APP_ID), REVIEW);
        renderWizard();

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        await waitFor(() => expect(queryClient.getQueryData(appInstallReviewQueryKey(APP_ID))).toBeUndefined());

        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(reviewGets).toBe(1);
    });

    // The marketplace starts the installation with one click: the wizard is open at once, has no
    // button of its own, and tells its host when it closes.
    it("opens at once without its own button when the host asks for it", async () => {
        const onOpenChange = vi.fn<(open: boolean) => void>();
        render(
            <QueryClientProvider client={queryClient}>
                <AppInstallWizard appId={APP_ID} app={APP} autoOpen onOpenChange={onOpenChange} />
            </QueryClientProvider>,
        );

        expect(screen.getByRole("dialog", { name: "Install app" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });

    // A refused review (a choice or a package the app cannot deliver) is no unreachable server.
    it("shows the reason of a refused review, and the install cannot run", async () => {
        const refusal = { message: "The app cannot be delivered as asked: menu \"orders\" names no feature of this package", readableOnUi: false };
        vi.spyOn(Axios, "get").mockRejectedValue(new AxiosError("Request failed with status code 400", "ERR_BAD_REQUEST", config, undefined, {
            ...respond(refusal), status: 400, statusText: "Bad Request",
        }));
        // The review GET is asked once: a refusal does not go away by asking again.
        queryClient.setQueryDefaults(appInstallReviewQueryKey(APP_ID), { retry: false });
        try {
            renderWizard();

            fireEvent.click(screen.getByRole("button", { name: "Install" }));
            fireEvent.click(screen.getByRole("button", { name: "Next" }));

            expect(await screen.findByText(`Installation not possible. ${refusal.message}`)).toBeTruthy();
            expect(screen.queryByText(/not reachable/)).toBeNull();
            expect((screen.getByRole("button", { name: "Run installation" }) as HTMLButtonElement).disabled).toBe(true);
        } finally {
            queryClient.setQueryDefaults(appInstallReviewQueryKey(APP_ID), {});
        }
    });

    it("asks a refused review again when the operator goes Back and Next, so an app fixed meanwhile can be installed", async () => {
        reviewRefusal = "The package has no manifest.";
        renderWizard();
        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        expect(await screen.findByText("Installation not possible. The package has no manifest.")).toBeTruthy();
        expect(reviewGets).toBe(1);

        // The app was fixed while the dialog stayed open.
        reviewRefusal = undefined;
        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(reviewGets).toBe(2);
        expect(screen.queryByText(/Installation not possible/)).toBeNull();
        expect((screen.getByRole("button", { name: "Run installation" }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("tells its host when the dialog opens and closes", async () => {
        const onOpenChange = vi.fn<(open: boolean) => void>();
        renderWizard(onOpenChange);

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(await screen.findByRole("button", { name: "Close dialog" }));

        expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });

    it("asks for the optional sidecars in their own step, shows the choice in the review and sends it with the install", async () => {
        review = { ...REVIEW, sidecars: [GOTENBERG, SAMBA, EXTRA] };
        renderWizard(undefined, { ...APP, managed: true });

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        // One checkbox per optional sidecar, at the default of the manifest. A required one has none.
        // The wizard saves later, so it is a herp-ui Checkbox: role `checkbox`, its state in `aria-checked`.
        const samba = await screen.findByRole("checkbox", { name: "Samba" });
        const extra = screen.getByRole("checkbox", { name: "Extra" });
        expect(samba.getAttribute("aria-checked")).toBe("false");
        expect(extra.getAttribute("aria-checked")).toBe("true");
        expect(screen.queryByRole("checkbox", { name: "Gotenberg" })).toBeNull();
        expect(screen.getByText("Sidecars")).toBeTruthy();

        fireEvent.click(samba);
        await waitFor(() => expect(samba.getAttribute("aria-checked")).toBe("true"));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(screen.getByTestId("review-choice").textContent).toBe(JSON.stringify({ samba: true, extra: true }));
        expect(screen.getByTestId("review-managed").textContent).toBe("true");

        fireEvent.click(screen.getByRole("button", { name: "Run installation" }));

        await waitFor(() => expect(posts).toHaveLength(1));
        expect(posts[0].url).toMatch(new RegExp(`/apps/install/${APP_ID}$`));
        expect(posts[0].body).toEqual({ sidecars: { samba: true, extra: true } });
        expect(reviewGets).toBe(1);
    });

    it("has no sidecar step without optional sidecars and installs without a body", async () => {
        review = { ...REVIEW, sidecars: [GOTENBERG] };
        renderWizard(undefined, { ...APP, managed: true });

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(screen.queryByText("Sidecars")).toBeNull();
        expect(screen.getByTestId("review-choice").textContent).toBe("null");

        fireEvent.click(screen.getByRole("button", { name: "Run installation" }));

        await waitFor(() => expect(posts).toHaveLength(1));
        expect(posts[0].body).toBeUndefined();
    });

    it("has no sidecar step for an app herp does not run, because nothing would start its sidecars", async () => {
        review = { ...REVIEW, sidecars: [SAMBA] };
        renderWizard();

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText("Review loaded")).toBeTruthy();
        expect(screen.queryByRole("checkbox", { name: "Samba" })).toBeNull();
        expect(screen.queryByText("Sidecars")).toBeNull();
        expect(screen.getByTestId("review-managed").textContent).toBe("false");
    });

    describe("the permissions for the default user role", () => {
        const USERS = { label: "Products", type: "allow", schema: "Content__masterdata", actions: ["all"] };

        const toReview = async () => {
            fireEvent.click(screen.getByRole("button", { name: "Install" }));
            fireEvent.click(screen.getByRole("button", { name: "Next" }));
            expect(await screen.findByText("Review loaded")).toBeTruthy();
        };

        it("are granted by default: the checkbox is checked and the install sends no body", async () => {
            review = { ...REVIEW, userRolePermissions: [USERS] } as unknown as IAppReviewData;
            renderWizard();
            await toReview();

            const grant = await screen.findByRole("checkbox", { name: "Give every user these permissions" });
            expect(grant.getAttribute("aria-checked")).toBe("true");
            // The hint fits a checkbox: it says what happens without the check mark.
            expect(screen.getAllByText("Without it, nobody but administrators can work with the content of the app until you grant it in the roles.").length).toBeGreaterThan(0);
            expect(screen.queryByText(/Switched off/)).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "Run installation" }));

            await waitFor(() => expect(posts).toHaveLength(1));
            expect(posts[0].body).toBeUndefined();
        });

        it("are not granted when the operator unchecks them", async () => {
            review = { ...REVIEW, userRolePermissions: [USERS] } as unknown as IAppReviewData;
            renderWizard();
            await toReview();

            const grant = await screen.findByRole("checkbox", { name: "Give every user these permissions" });
            fireEvent.click(grant);
            await waitFor(() => expect(grant.getAttribute("aria-checked")).toBe("false"));
            fireEvent.click(screen.getByRole("button", { name: "Run installation" }));

            await waitFor(() => expect(posts).toHaveLength(1));
            expect(posts[0].body).toEqual({ userRolePermissions: false });
        });

        it("travel next to the choice of sidecars", async () => {
            review = { ...REVIEW, sidecars: [SAMBA], userRolePermissions: [USERS] } as unknown as IAppReviewData;
            renderWizard(undefined, { ...APP, managed: true });

            fireEvent.click(screen.getByRole("button", { name: "Install" }));
            fireEvent.click(screen.getByRole("button", { name: "Next" }));
            await screen.findByRole("checkbox", { name: "Samba" });
            fireEvent.click(screen.getByRole("button", { name: "Next" }));
            expect(await screen.findByText("Review loaded")).toBeTruthy();

            fireEvent.click(await screen.findByRole("checkbox", { name: "Give every user these permissions" }));
            fireEvent.click(screen.getByRole("button", { name: "Run installation" }));

            await waitFor(() => expect(posts).toHaveLength(1));
            expect(posts[0].body).toEqual({ sidecars: { samba: false }, userRolePermissions: false });
        });

        it("have no checkbox when the app asks for none", async () => {
            renderWizard();
            await toReview();

            expect(screen.queryByRole("checkbox", { name: "Give every user these permissions" })).toBeNull();
        });
    });
});
