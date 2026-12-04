import type { IApp, IAppInstallationResponse, IAppManifestSidecar, IAppReviewData, IPermission } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse } from "axios";
import type { AppApiHandler, IAppApiMock, IDeferred } from "../../../../../test/util/appApiMock";
import type { IReviewAnswer } from "../../../../../test/util/appReviewFixtures";
import Axios from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "../../../../../test/util/test-utils";
import { deferred, mockAppApi, refuse, respond, reviewRoute } from "../../../../../test/util/appApiMock";
import {
    CUSTOMS, CUSTOMS_LINE, DEPOT, DEPOT_APP_ID, INVOICING, TRACKING, busyLine, deliveryRefusal, depotAnswers, depotReviewFor, reviewOf,
} from "../../../../../test/util/appReviewFixtures";
import Config from "../../../../Config";
import { queryClient } from "../../../../utils/queryClient";
import { appInstallReviewQueryKey } from "../shared/appQueries";
import AppInstallWizard from "./AppInstallWizard";

/**
 * @file Spec of the choice of features in the install wizard, with the real review and the real
 * herp Form. A package without features keeps its review read without a query and its install
 * bodies. The Features section is preset from the answer, and an untouched choice posts no
 * features. Each change asks the review for exactly the switchable features that are on, and Run
 * posts that list, but only once the answer of that choice is in. A refused choice shows each
 * problem as a list item under the switches, is asked once, and switching back to a choice
 * already answered needs no request. A feature that another one needs is never posted. The
 * unchecked grant for the default user role, the sidecar step and the switches stay while answers
 * load or are refused, also after Back and Next, and Next asks a refused choice again. A new dialog
 * starts without a choice, and a run the server refuses can be run again with the same choice.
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

// Every bundle in these answers ships its bundle yml, so the directory is never asked.
vi.mock("../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => undefined, strictNameOf: () => undefined }),
}));

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const PATH = appInstallReviewQueryKey(DEPOT_APP_ID)[0];
const APP: IApp = { _hid: DEPOT_APP_ID, type: "app", bundle: DEPOT, name: "depot", label: "Depot", host: "depot", port: 6200, version: "1.0.0", installed: false };
const INSTALLED: IAppInstallationResponse = { installed: true, user: "", password: "", apiKey: "", apiSecret: "" };

/** A permission the app asks for, for the default user role too. */
const PERMISSION: Omit<IPermission, "_hid"> = { label: "Shipments", type: "allow", schema: "Content__depot", actions: ["read"] };

/** An optional sidecar, off by default. */
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };

/** A second problem of the choice of Customs desk, so its refusal lists two lines. */
const CUSTOMS_SECOND_LINE = "feature \"customsDesk\" needs bundle \"customs\", which no installed app delivers";

/** The head of a refused delivery plan, after the lead of the install wizard. */
const REFUSAL_HEAD = "Installation not possible. The app cannot be delivered as asked:";

/** The labels of the Depot features, in package order. */
const FEATURE_LABELS = ["Invoicing", "Ledger", "Customs desk", "Tracking", "Supplier data", "Returns", "Notes", "Archive"];

/** The install POST: the app is installed. */
const INSTALLS: Record<string, AppApiHandler> = { [PATH]: () => respond(INSTALLED) };

/** The Depot app api: the review answers by choice, and the install POST. */
const mockDepot = (answers: ReadonlyArray<IReviewAnswer> = depotAnswers, post: Record<string, AppApiHandler> = INSTALLS): IAppApiMock =>
    mockAppApi({ get: { [PATH]: reviewRoute(answers) }, post });

/** A table of answers with these parts in every review. */
const withParts = (answers: ReadonlyArray<IReviewAnswer>, parts: Partial<IAppReviewData>): Array<IReviewAnswer> =>
    answers.map((answer) => (answer.review ? { ...answer, review: { ...answer.review, ...parts } } : answer));

const wizardOf = (app: IApp = APP) => (
    <QueryClientProvider client={queryClient}>
        <AppInstallWizard appId={DEPOT_APP_ID} app={app} />
    </QueryClientProvider>
);

const renderWizard = (app: IApp = APP) => render(wizardOf(app));

/** Lets the forms run their effects: a re-seed, and the onChange that follows it. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

const box = (label: string): HTMLElement => screen.getByRole("checkbox", { name: label });
const isChecked = (label: string): boolean => box(label).getAttribute("aria-checked") === "true";
const isLocked = (label: string): boolean => box(label).getAttribute("aria-disabled") === "true";
const runButton = (): HTMLButtonElement => screen.getByRole("button", { name: "Run installation" }) as HTMLButtonElement;
const grantBox = (): HTMLElement => screen.getByRole("checkbox", { name: "Give every user these permissions" });

/** Clicks the checkbox of a feature and lets the form report it. */
const toggle = async (label: string) => {
    fireEvent.click(box(label));
    await settle();
};

/** Waits until Run may start: the answer on screen belongs to the current choice. */
const untilRunnable = () => waitFor(() => expect(runButton().disabled).toBe(false));

/** Opens the wizard, goes to the review step and waits for the answer without a choice. */
const toReview = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("checkbox", { name: "Invoicing" });
    await settle();
    await untilRunnable();
};

/** The choice of each review GET, in order: undefined for none, [] for the empty choice. */
const reviewChoices = (api: IAppApiMock) => api.to("get", PATH).map(({ features }) => features);

/** The body of each install POST, in order. */
const postBodies = (api: IAppApiMock) => api.to("post", PATH).map(({ body }) => body);

/** The urls of the review GETs, with their query. */
const reviewUrls = (): Array<string> => vi.mocked(Axios.get).mock.calls.map(([url]) => url).filter((url) => url.includes(PATH));

/** Clicks Run and waits for this many install POSTs. */
const run = async (api: IAppApiMock, posts = 1) => {
    fireEvent.click(runButton());
    await waitFor(() => expect(api.to("post", PATH)).toHaveLength(posts));
};

// Each row mounts the real Form and the real review. On a busy machine a row can take longer than the
// default 5 s, and a row that times out inside act() leaves React's act scope open for the rows after it.
describe("AppInstallWizard with features", { timeout: 20_000 }, () => {
    describe("a package without features", () => {
        it("asks for the review without a query and installs without a body", async () => {
            const api = mockAppApi({ get: { [PATH]: () => respond(reviewOf({ permissions: [PERMISSION] })) }, post: INSTALLS });
            renderWizard();

            fireEvent.click(screen.getByRole("button", { name: "Install" }));
            fireEvent.click(screen.getByRole("button", { name: "Next" }));
            expect(await screen.findByText("Following permissions")).toBeTruthy();
            expect(screen.queryByText("Features")).toBeNull();
            expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
            await untilRunnable();

            await run(api);
            expect(reviewChoices(api)).toEqual([undefined]);
            expect(reviewUrls()).toEqual([`${Config.backend_uri}${PATH}`]);
            expect(postBodies(api)).toEqual([undefined]);
        });

        it("sends only the unchecked grant for the default user role", async () => {
            const api = mockAppApi({ get: { [PATH]: () => respond(reviewOf({ userRolePermissions: [PERMISSION] })) }, post: INSTALLS });
            renderWizard();

            fireEvent.click(screen.getByRole("button", { name: "Install" }));
            fireEvent.click(screen.getByRole("button", { name: "Next" }));
            fireEvent.click(await screen.findByRole("checkbox", { name: "Give every user these permissions" }));
            await waitFor(() => expect(grantBox().getAttribute("aria-checked")).toBe("false"));
            expect(screen.queryByText("Features")).toBeNull();
            await untilRunnable();

            await run(api);
            expect(reviewChoices(api)).toEqual([undefined]);
            expect(postBodies(api)).toEqual([{ userRolePermissions: false }]);
        });
    });

    it("presets the features from the answer and posts no features when the choice is untouched", async () => {
        const api = mockDepot();
        renderWizard();
        await toReview();

        expect(FEATURE_LABELS.filter(isChecked)).toEqual(["Tracking", "Supplier data", "Returns"]);
        expect(screen.getByText("Requirements")).toBeTruthy();

        await run(api);
        expect(reviewChoices(api)).toEqual([undefined]);
        expect(postBodies(api)).toEqual([undefined]);
    });

    it("asks for exactly the switchable features that are on when an off feature is checked, and posts that list", async () => {
        const api = mockDepot();
        renderWizard();
        await toReview();

        await toggle("Invoicing");
        await untilRunnable();

        expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING]]);
        expect(reviewUrls()[1]).toBe(`${Config.backend_uri}${PATH}?features=${INVOICING}&features=${TRACKING}`);
        await run(api);
        expect(postBodies(api)).toEqual([{ features: [INVOICING, TRACKING] }]);
    });

    it("asks with 'features=' when every feature on by default is unchecked, and posts an empty list", async () => {
        const api = mockDepot();
        renderWizard();
        await toReview();

        await toggle("Tracking");
        await untilRunnable();

        expect(reviewChoices(api)).toEqual([undefined, []]);
        expect(reviewUrls()[1]).toBe(`${Config.backend_uri}${PATH}?features=`);
        await run(api);
        expect(postBodies(api)).toEqual([{ features: [] }]);
    });

    it("keeps Run disabled until the answer of the new choice arrives", async () => {
        const later = deferred<AxiosResponse<unknown>>();
        const depot = reviewRoute(depotAnswers);
        const api = mockAppApi({ get: { [PATH]: (request) => (request.features ? later.promise : depot(request)) }, post: INSTALLS });
        renderWizard();
        await toReview();

        await toggle("Invoicing");
        await waitFor(() => expect(reviewChoices(api)).toHaveLength(2));
        await settle();

        // The switches stay and a spinner shows. The review of the earlier answer is hidden.
        expect(runButton().disabled).toBe(true);
        expect(screen.getAllByRole("checkbox")).toHaveLength(FEATURE_LABELS.length);
        expect(screen.getByRole("progressbar")).toBeTruthy();
        expect(screen.getByText("Checking dependencies and possible conflicts…")).toBeTruthy();
        expect(screen.queryByText("Requirements")).toBeNull();

        await act(async () => later.resolve(respond(depotReviewFor([INVOICING, TRACKING]))));
        await untilRunnable();
        expect(screen.queryByRole("progressbar")).toBeNull();
        expect(screen.queryByText("Checking dependencies and possible conflicts…")).toBeNull();
        expect(screen.getByText("Requirements")).toBeTruthy();
        expect(screen.getByText("Also switches on in other apps")).toBeTruthy();
    });

    it("keeps Run disabled after two quick changes until the last choice is answered, also when an earlier answer comes later", async () => {
        const held = new Map<string, IDeferred<AxiosResponse<unknown>>>();
        const keyOf = (choice: ReadonlyArray<string>) => [...choice].sort().join(",");
        const depot = reviewRoute(depotAnswers);
        const api = mockAppApi({
            get: {
                [PATH]: (request) => {
                    if (request.features === undefined) {
                        return depot(request);
                    }
                    const later = deferred<AxiosResponse<unknown>>();
                    held.set(keyOf(request.features), later);
                    return later.promise;
                },
            },
            post: INSTALLS,
        });
        renderWizard();
        await toReview();

        await toggle("Invoicing");
        await toggle("Tracking");
        await waitFor(() => expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING], [INVOICING]]));

        // The answer of the first change comes after the second change was asked.
        await act(async () => held.get(keyOf([INVOICING, TRACKING]))?.resolve(respond(depotReviewFor([INVOICING, TRACKING]))));
        await settle();
        expect(runButton().disabled).toBe(true);
        expect(isChecked("Tracking")).toBe(false);

        await act(async () => held.get(keyOf([INVOICING]))?.resolve(respond(depotReviewFor([INVOICING]))));
        await untilRunnable();
        await run(api);
        expect(postBodies(api)).toEqual([{ features: [INVOICING] }]);
    });

    it("shows a refused choice with each problem as a list item under the switches, asks it once, and switching back needs no request", async () => {
        const api = mockDepot([{ choice: [CUSTOMS], refusal: deliveryRefusal([CUSTOMS_LINE, CUSTOMS_SECOND_LINE]) }, ...depotAnswers]);
        renderWizard();
        await toReview();
        await toggle("Tracking");
        await untilRunnable();

        await toggle("Customs desk");

        const head = await screen.findByText(REFUSAL_HEAD);
        const alert = head.closest("[role=alert]") as HTMLElement;
        expect(within(alert).getAllByRole("listitem").map((item) => item.textContent)).toEqual([CUSTOMS_LINE, CUSTOMS_SECOND_LINE]);
        // The switches stay with the refused choice. The review and Run wait for a choice the app can deliver.
        expect(screen.getAllByRole("checkbox")).toHaveLength(FEATURE_LABELS.length);
        expect(isChecked("Customs desk")).toBe(true);
        expect(isChecked("Tracking")).toBe(false);
        expect(screen.queryByText("Requirements")).toBeNull();
        expect(runButton().disabled).toBe(true);

        // A refusal comes back the same when asked again, so it is asked once: the read declares it
        // quiet, and the review read asks a quiet refusal once (useAppReview.spec).
        expect(reviewChoices(api)).toEqual([undefined, [], [CUSTOMS]]);
        expect(api.to("get", PATH).map(({ quietStatuses }) => quietStatuses)).toEqual([[400], [400], [400]]);

        await toggle("Customs desk");
        await untilRunnable();
        expect(screen.queryByText(REFUSAL_HEAD)).toBeNull();
        expect(screen.getByText("Requirements")).toBeTruthy();
        expect(reviewChoices(api)).toEqual([undefined, [], [CUSTOMS]]);
    });

    it("never posts a feature that another one needs, and unchecking that one asks without both", async () => {
        const api = mockDepot([...depotAnswers, { choice: [TRACKING], review: depotReviewFor(undefined) }]);
        renderWizard();
        await toReview();

        await toggle("Invoicing");
        await untilRunnable();
        expect(isChecked("Ledger")).toBe(true);
        expect(isLocked("Ledger")).toBe(true);

        await toggle("Invoicing");
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING], [TRACKING]]);
        expect(isChecked("Ledger")).toBe(false);
        expect(isLocked("Ledger")).toBe(false);

        // That choice was answered in this dialog already.
        await toggle("Invoicing");
        await untilRunnable();
        expect(reviewChoices(api)).toHaveLength(3);

        await run(api);
        expect(postBodies(api)).toEqual([{ features: [INVOICING, TRACKING] }]);
    });

    it("keeps an unchecked grant for the default user role through a feature switch", async () => {
        const api = mockDepot(withParts(depotAnswers, { userRolePermissions: [PERMISSION] }));
        renderWizard();
        await toReview();

        fireEvent.click(grantBox());
        await waitFor(() => expect(grantBox().getAttribute("aria-checked")).toBe("false"));

        await toggle("Invoicing");
        await untilRunnable();
        expect(grantBox().getAttribute("aria-checked")).toBe("false");

        await run(api);
        expect(postBodies(api)).toEqual([{ features: [INVOICING, TRACKING], userRolePermissions: false }]);
    });

    it("keeps a managed app with an optional sidecar on the review step with Back and Run after a refused choice", async () => {
        const api = mockDepot(withParts([
            ...depotAnswers,
            { choice: [CUSTOMS, TRACKING], refusal: deliveryRefusal([CUSTOMS_LINE]) },
            { choice: [TRACKING], review: depotReviewFor(undefined) },
        ], { sidecars: [SAMBA] }));
        renderWizard({ ...APP, managed: true });

        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        await screen.findByRole("checkbox", { name: "Samba" });
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await settle();
        await untilRunnable();

        await toggle("Customs desk");
        expect(await screen.findByText(REFUSAL_HEAD)).toBeTruthy();

        // Still the review step of the four steps: the switches, Back, and Run, which waits.
        expect(screen.getByText("Sidecars")).toBeTruthy();
        expect(screen.getAllByRole("checkbox")).toHaveLength(FEATURE_LABELS.length);
        expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
        expect(runButton().disabled).toBe(true);

        await toggle("Customs desk");
        await untilRunnable();
        await run(api);
        expect(postBodies(api)).toEqual([{ sidecars: { samba: false }, features: [TRACKING] }]);
    });

    it("after a refused choice, Back and Next keep the switches and the choice, and Next asks the refused choice again", async () => {
        const api = mockDepot();
        renderWizard();
        await toReview();
        await toggle("Tracking");
        await untilRunnable();
        await toggle("Customs desk");
        expect(await screen.findByText(REFUSAL_HEAD)).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        fireEvent.click(await screen.findByRole("button", { name: "Next" }));

        await screen.findByRole("checkbox", { name: "Customs desk" });
        await settle();
        expect(screen.getAllByRole("checkbox")).toHaveLength(FEATURE_LABELS.length);
        expect(isChecked("Customs desk")).toBe(true);
        expect(isChecked("Tracking")).toBe(false);
        expect(screen.getByText(REFUSAL_HEAD)).toBeTruthy();
        expect(runButton().disabled).toBe(true);

        await toggle("Customs desk");
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [], [CUSTOMS], [CUSTOMS]]);
    });

    it("starts a new dialog without a choice: every choice is dropped and the review is asked without a query", async () => {
        const api = mockDepot();
        const { rerender } = renderWizard();
        await toReview();
        await toggle("Invoicing");
        await untilRunnable();

        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        fireEvent.click(screen.getByRole("button", { name: "Install" }));
        await waitFor(() => expect(queryClient.getQueryCache().findAll({ queryKey: [PATH] }).filter(({ queryKey }) => queryKey.length > 1)).toEqual([]));

        // The intro step reads no review, also when the page renders the wizard again.
        rerender(wizardOf());
        await settle();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING]]);

        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await settle();
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING], undefined]);
        expect(isChecked("Invoicing")).toBe(false);
        expect(isChecked("Tracking")).toBe(true);

        await run(api);
        expect(postBodies(api)).toEqual([undefined]);
    });

    it("shows a run refused with a busy line in the run step, and Back keeps the choice so Run posts the same list", async () => {
        let posts = 0;
        const api = mockDepot(depotAnswers, {
            [PATH]: () => {
                posts += 1;
                if (posts === 1) {
                    throw refuse(deliveryRefusal([busyLine("Safety net")]));
                }
                return respond(INSTALLED);
            },
        });
        renderWizard();
        await toReview();
        await toggle("Invoicing");
        await untilRunnable();

        await run(api);
        const line = await screen.findByText(busyLine("Safety net"));
        expect(line.closest("[role=alert]")).toBeTruthy();
        expect(screen.getByText("The app cannot be delivered as asked:")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await settle();
        expect(isChecked("Invoicing")).toBe(true);
        expect(isChecked("Tracking")).toBe(true);
        await untilRunnable();

        await run(api, 2);
        expect(await screen.findByText("App installed successfully.")).toBeTruthy();
        expect(postBodies(api)).toEqual([{ features: [INVOICING, TRACKING] }, { features: [INVOICING, TRACKING] }]);
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING, TRACKING]]);
    });
});
