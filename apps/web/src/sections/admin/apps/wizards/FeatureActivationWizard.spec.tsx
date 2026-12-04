import type { IAppFeatureActivation, IAppReviewData, IAppReviewFeature } from "herp-types";
import type { ReactNode } from "react";
import type { AppApiHandler, IAppApiMock } from "../../../../../test/util/appApiMock";
import type { IReviewAnswer } from "../../../../../test/util/appReviewFixtures";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "../../../../../test/util/test-utils";
import { deferred, mockAppApi, refuse, respond, reviewRoute } from "../../../../../test/util/appApiMock";
import {
    ALREADY_F, BILLING, CUSTOMS, CUSTOMS_LINE, DEPOT_APP_ID, INVOICING, LEDGER, SAFETY_APP_ID, TRACKING, UNKNOWN_F,
    busyLine, deliveryRefusal, depotAnswers, depotReviewFor,
} from "../../../../../test/util/appReviewFixtures";
import { queryClient } from "../../../../utils/queryClient";
import { appFeatureReviewPath, appQueryKey } from "../shared/appQueries";
import FeatureActivationWizard from "./FeatureActivationWizard";

/**
 * @file Spec of the wizard that switches on features of an installed app, with the real Features
 * section and the real review. Opening it reads the review without a choice once, with the quiet
 * refusals of the app page that shares that read, and nothing is read before. A checked feature
 * reads the review of that choice, and "Switch on" waits for its answer. Unchecking the last one
 * shows the answer without a choice again, without a request. "Switch on" posts the chosen
 * features, or without a choice the features that are already there, and never one that is only
 * needed by them or that the answer shows installed. Nothing to switch on keeps it disabled. A
 * refused choice shows each of its problems, is asked once and keeps the switches. The review shows
 * only what an activation changes: other apps, requirements, configuration and migrations, never
 * what the manifest asks for. While the run is on its way the dialog cannot be closed. The run step
 * shows the live progress of the run started from this dialog, with "Switching on…" until it is
 * there, and keeps it after the end. Its end names what was switched on, also in other apps, or
 * shows why it failed with a hint to reapply, and Back reads the review again. A run after Back
 * shows only its own progress. After the run, also a failed one, the app and the review without
 * a choice are loaded again. A run that switched on forgets the reviews of a choice. Opening the
 * wizard again forgets the reviews of a choice from before. It tells its host when its dialog opens
 * and closes, so the host keeps it while the dialog shows the result.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount. Its X asks
// `canClose` first, like the real one.
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, onClose, canClose, children }: {
        open: boolean;
        label: string;
        onClose?: () => void;
        canClose?: () => boolean | Promise<boolean>;
        children: ReactNode;
    }) => (open
        ? (
            <div role="dialog" aria-label={label}>
                <button onClick={() => { if ((canClose ? canClose() : true) === true) { onClose?.(); } }}>Close dialog</button>
                {children}
            </div>
        )
        : null),
}));

// The live progress has its own spec. Here it shows what it was given: the app, the time of the
// run it shows, whether the run is on its way, and its placeholder.
vi.mock("./AppInstallProgress", () => ({
    default: ({ appId, since, running, placeholder }: { appId: string; since?: number; running?: boolean; placeholder?: string }) => (
        <div data-progress={appId} data-since={since ?? ""} data-running={String(running)}>{placeholder}</div>
    ),
}));

// Every bundle in these answers ships its bundle yml, so the directory is never asked.
vi.mock("../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => undefined, strictNameOf: () => undefined }),
}));

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const REVIEW_PATH = appFeatureReviewPath(DEPOT_APP_ID);
const RUN_PATH = `/apps/${DEPOT_APP_ID}/features`;

/** A Depot answer with one feature changed. */
function withFeature(review: IAppReviewData, hid: string, parts: Partial<IAppReviewFeature>): IAppReviewData {
    return { ...review, features: (review.features ?? []).map((feature) => (feature.hid === hid ? { ...feature, ...parts } : feature)) };
}

/**
 * The answers of the activation review of an installed Depot. Without a choice it shows today's
 * state: nothing is on by default after the install, and Returns is already there, so a run takes
 * it over. A choice is answered like the install review of that choice.
 */
const ACTIVATION_ANSWERS: ReadonlyArray<IReviewAnswer> = [
    { choice: undefined, review: depotReviewFor([]) },
    ...depotAnswers.filter((answer) => answer.choice !== undefined && answer.choice.length > 0),
];

/** What a run switched on, as the api answers it. */
const ACTIVATED: IAppFeatureActivation = { activated: [INVOICING] };

/** Mocks the review and the run of the activation. */
const mockApi = (review: AppApiHandler = reviewRoute(ACTIVATION_ANSWERS), run: AppApiHandler = () => respond(ACTIVATED)): IAppApiMock =>
    mockAppApi({ get: { [REVIEW_PATH]: review }, post: { [RUN_PATH]: run } });

const renderWizard = (onOpenChange?: (open: boolean) => void) => render(
    <QueryClientProvider client={queryClient}>
        <FeatureActivationWizard appId={DEPOT_APP_ID} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
);

/** Lets the form run its effects: a re-seed, and an onChange that follows it. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

const box = (label: string): HTMLElement => screen.getByRole("checkbox", { name: label });
const isChecked = (label: string): boolean => box(label).getAttribute("aria-checked") === "true";
const switchOnButton = (): HTMLButtonElement => screen.getByRole("button", { name: "Switch on" });

/** Opens the wizard and waits for the switches of the first answer. */
async function open(): Promise<void> {
    fireEvent.click(screen.getByRole("button", { name: "Switch on features" }));
    await screen.findByRole("checkbox", { name: "Invoicing" });
    await settle();
}

/** Clicks the checkbox of a feature and lets the form report it. */
async function toggle(label: string): Promise<void> {
    fireEvent.click(box(label));
    await settle();
}

/** The live progress of the run, as the mock above shows it, or null while it is not there. */
const progress = (): HTMLElement | null => document.querySelector("[data-progress]");

/** The progress of the run, which must be there. */
const shownProgress = (): HTMLElement => {
    const shown = progress();
    if (!shown) {
        throw new Error("The progress of the run is not there");
    }
    return shown;
};

/** The choices of the review GETs, in order: undefined for a GET without a choice. */
const readChoices = (api: IAppApiMock): Array<Array<string> | undefined> => api.to("get", REVIEW_PATH).map((request) => request.features);

// Each row mounts the real Form and the real review. On a busy machine a row can take longer than the
// default 5 s, and a row that times out inside act() leaves React's act scope open for the rows after it.
describe("FeatureActivationWizard", { timeout: 20_000 }, () => {
    it("reads the review without a choice once when it opens, and nothing to switch on keeps 'Switch on' disabled", async () => {
        // Returns is installed here, so nothing is already there to take over.
        const nothingToTake = withFeature(depotReviewFor([]), ALREADY_F, { state: "installed" });
        const api = mockApi(reviewRoute([{ choice: undefined, review: nothingToTake }]));
        renderWizard();
        // The button alone reads nothing.
        await settle();
        expect(readChoices(api)).toEqual([]);

        await open();
        expect(screen.getByRole("dialog", { name: "Switch on features" })).toBeTruthy();
        expect(screen.getByText("Switching on cannot be undone here: taking a feature out again is manual work.")).toBeTruthy();
        expect(readChoices(api)).toEqual([undefined]);
        // The page reads the same review without a choice, so the wizard declares the same refusals quiet.
        expect(api.to("get", REVIEW_PATH)[0].quietStatuses).toEqual([400, 403, 503]);
        // Nothing is chosen, and nothing is there to take over.
        expect(isChecked("Invoicing")).toBe(false);
        expect(switchOnButton().disabled).toBe(true);
        expect(api.to("post", RUN_PATH)).toHaveLength(0);
    });

    it("reads the review of a checked feature, waits for its answer, then switches on exactly that feature", async () => {
        const held = deferred<ReturnType<typeof respond>>();
        const api = mockApi(({ features }) => (features?.length ? held.promise : respond(depotReviewFor([]))));
        renderWizard();
        await open();
        expect(switchOnButton().disabled).toBe(false);

        await toggle("Invoicing");
        expect(readChoices(api)).toEqual([undefined, [INVOICING]]);
        // Only the wizard reads a choice. It shows a refused one itself.
        expect(api.to("get", REVIEW_PATH)[1].quietStatuses).toEqual([400]);
        // The answer on screen belongs to no choice: it cannot be run for this one.
        expect(switchOnButton().disabled).toBe(true);
        expect(isChecked("Invoicing")).toBe(true);
        // The wait says what is being checked.
        expect(screen.getByText("Checking dependencies and possible conflicts…")).toBeTruthy();

        held.resolve(respond(depotReviewFor([INVOICING])));
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));
        expect(screen.queryByText("Checking dependencies and possible conflicts…")).toBeNull();
        // Ledger comes with Invoicing: it is needed, never chosen.
        expect(within(box("Ledger").closest("[data-look]") as HTMLElement).getByText("Needed")).toBeTruthy();

        fireEvent.click(switchOnButton());
        await waitFor(() => expect(api.to("post", RUN_PATH)).toHaveLength(1));
        expect(api.to("post", RUN_PATH)[0].body).toEqual({ features: [INVOICING] });
    });

    it("shows the answer without a choice again when the last checked feature is unchecked, without a request", async () => {
        const api = mockApi();
        renderWizard();
        await open();

        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        expect(isChecked("Invoicing")).toBe(false);
        expect(readChoices(api)).toEqual([undefined, [INVOICING]]);
        fireEvent.click(switchOnButton());
        await waitFor(() => expect(api.to("post", RUN_PATH)).toHaveLength(1));
        expect(api.to("post", RUN_PATH)[0].body).toEqual({ features: [ALREADY_F] });
    });

    it("without a choice switches on the features that are already there, and nothing else", async () => {
        const api = mockApi();
        renderWizard();
        await open();

        fireEvent.click(switchOnButton());
        await waitFor(() => expect(api.to("post", RUN_PATH)).toHaveLength(1));
        expect(api.to("post", RUN_PATH)[0].body).toEqual({ features: [ALREADY_F] });
    });

    it("shows each problem of a refused choice, asks for it once, keeps the switches and disables 'Switch on'", async () => {
        const api = mockApi();
        renderWizard();
        await open();

        await toggle("Customs desk");
        const refusal = await screen.findByText("Switching on not possible. The app cannot be delivered as asked:");
        expect(within(refusal.closest("[role=alert]") as HTMLElement).getByText(CUSTOMS_LINE)).toBeTruthy();
        await settle();

        expect(readChoices(api)).toEqual([undefined, [CUSTOMS]]);
        expect(screen.getAllByRole("checkbox")).toHaveLength(8);
        expect(isChecked("Customs desk")).toBe(true);
        expect(switchOnButton().disabled).toBe(true);
        // The review of a choice shows only once its answer is in.
        expect(screen.queryByText("Requirements")).toBeNull();
    });

    it("reviews only the other apps, the requirements and the configuration, never what the manifest asks for", async () => {
        const withManifest: IAppReviewData = {
            ...depotReviewFor([]),
            permissions: [{ label: "Shipments", type: "allow", schema: "Content__shipping", actions: ["read"] }],
            sidecars: [{ name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" }],
            manifest: { name: "depot", label: "Depot", bundle: "depot", hid: DEPOT_APP_ID, version: "1.0.0", ingress: [{ port: 445, label: "File share" }] },
            publicApi: { prefix: "depot" },
            actAsUser: true,
        };
        mockApi(reviewRoute([{ choice: undefined, review: withManifest }, { choice: [INVOICING], review: { ...depotReviewFor([INVOICING]), sidecars: withManifest.sidecars } }]));
        renderWizard();
        await open();

        expect(screen.getByText("Requirements")).toBeTruthy();
        expect(screen.getByText("Following configuration")).toBeTruthy();
        await toggle("Invoicing");
        expect(await screen.findByText("Also switches on in other apps")).toBeTruthy();
        for (const heading of ["Following permissions", "Following sidecars", "Following ports it wants reachable", "A public api through herp Cloud", "Acting as the user"]) {
            expect(screen.queryByText(heading)).toBeNull();
        }
    });

    it("cannot be closed while switching on runs", async () => {
        const held = deferred<ReturnType<typeof respond>>();
        mockApi(undefined, () => held.promise);
        renderWizard();
        await open();

        fireEvent.click(switchOnButton());
        expect(await screen.findByText("Switching on…")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.getByRole("dialog", { name: "Switch on features" })).toBeTruthy();

        held.resolve(respond({ activated: [ALREADY_F] }));
        expect(await screen.findByRole("button", { name: "Done" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("names what it switched on, also in other apps, and shows a hid it cannot name", async () => {
        const activation: IAppFeatureActivation = {
            activated: [INVOICING, LEDGER, UNKNOWN_F],
            alsoActivated: [{ app: SAFETY_APP_ID, features: [BILLING] }],
        };
        mockApi(undefined, () => respond(activation));
        renderWizard();
        await open();
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        fireEvent.click(switchOnButton());
        expect(await screen.findByText(`Switched on: Invoicing, Ledger, ${UNKNOWN_F}.`)).toBeTruthy();
        expect(screen.getByText("Also switched on in Safety net: Billing.")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("shows each problem of a failed run and the hint to reapply, loads the app again, and Back reads the review again and keeps the choice", async () => {
        const failure = deliveryRefusal([busyLine("Safety net")]);
        let runs = 0;
        const api = mockApi(undefined, () => {
            runs += 1;
            if (runs === 1) {
                throw refuse(failure);
            }
            return respond(ACTIVATED);
        });
        renderWizard();
        await open();
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));
        // The record of the app, as the page holds it.
        queryClient.setQueryData(appQueryKey(DEPOT_APP_ID), { _hid: DEPOT_APP_ID });

        fireEvent.click(switchOnButton());
        const head = await screen.findByText("The app cannot be delivered as asked:");
        expect(within(head.closest("[role=alert]") as HTMLElement).getByText(busyLine("Safety net"))).toBeTruthy();
        expect(screen.getByText("If the run stopped partway, Reapply configuration on this page puts the rest of a feature in place.")).toBeTruthy();
        // The run may have stopped partway, so the page loads the app and its features again.
        await waitFor(() => expect(queryClient.getQueryState(appQueryKey(DEPOT_APP_ID))?.isInvalidated).toBe(true));
        expect(queryClient.getQueryState([REVIEW_PATH])?.isInvalidated).toBe(true);

        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await waitFor(() => expect(readChoices(api)).toEqual([undefined, [INVOICING], [INVOICING]]));
        await settle();
        expect(isChecked("Invoicing")).toBe(true);
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        // Run again posts the same choice.
        fireEvent.click(switchOnButton());
        await waitFor(() => expect(api.to("post", RUN_PATH)).toHaveLength(2));
        expect(api.to("post", RUN_PATH).map((request) => request.body)).toEqual([{ features: [INVOICING] }, { features: [INVOICING] }]);
    });

    it("after a run that stopped partway, Back shows the chosen feature installed and never posts it", async () => {
        // The run wrote the feature ymls before it broke. A feature whose yml is written counts as
        // installed, so the review of the choice now answers them installed. Returns is installed
        // too, so nothing is left to switch on.
        const afterBreak = [INVOICING, LEDGER, ALREADY_F].reduce(
            (review, hid) => withFeature(review, hid, { state: "installed", selected: true, requiredBy: [] }),
            depotReviewFor([INVOICING]),
        );
        let choiceReads = 0;
        const api = mockApi(({ features }) => {
            if (!features?.length) {
                return respond(depotReviewFor([]));
            }
            choiceReads += 1;
            return respond(choiceReads === 1 ? depotReviewFor([INVOICING]) : afterBreak);
        }, () => {
            throw refuse(deliveryRefusal([busyLine("Safety net")]));
        });
        renderWizard();
        await open();
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        fireEvent.click(switchOnButton());
        await screen.findByText("The app cannot be delivered as asked:");
        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await waitFor(() => expect(readChoices(api)).toEqual([undefined, [INVOICING], [INVOICING]]));
        await waitFor(() => expect(within(box("Invoicing").closest("[data-look]") as HTMLElement).getByText("Installed")).toBeTruthy());
        await settle();

        expect(switchOnButton().disabled).toBe(true);
        expect(api.to("post", RUN_PATH)).toHaveLength(1);
    });

    it("reads the review without a choice again after the run, and forgets the reviews of a choice", async () => {
        const api = mockApi();
        renderWizard();
        await open();
        await toggle("Invoicing");
        await toggle("Tracking");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        fireEvent.click(switchOnButton());
        expect(await screen.findByRole("button", { name: "Done" })).toBeTruthy();
        expect(api.to("post", RUN_PATH)[0].body).toEqual({ features: [INVOICING, TRACKING] });

        await waitFor(() => expect(readChoices(api).filter((choice) => choice === undefined)).toHaveLength(2));
        await settle();
        const keys = queryClient.getQueryCache().findAll({ queryKey: [REVIEW_PATH] }).map((query) => query.queryKey);
        expect(keys).toEqual([[REVIEW_PATH]]);
        // The reviews of a choice are not read again behind the operator's back.
        expect(readChoices(api)).toEqual([undefined, [INVOICING], [INVOICING, TRACKING], undefined]);
    });

    it("shows the live progress of its run from the time it started, and keeps it with what it switched on", async () => {
        const held = deferred<ReturnType<typeof respond>>();
        mockApi(undefined, () => held.promise);
        renderWizard();
        await open();
        // The review step has no progress.
        expect(progress()).toBeNull();

        const before = Date.now();
        fireEvent.click(switchOnButton());
        await waitFor(() => expect(progress()).not.toBeNull());
        const since = Number(shownProgress().getAttribute("data-since"));
        expect(shownProgress().getAttribute("data-progress")).toBe(DEPOT_APP_ID);
        expect(shownProgress().getAttribute("data-running")).toBe("true");
        expect(shownProgress().textContent).toBe("Switching on…");
        // Only the run started here: the run document keeps the last run of the app.
        expect(since).toBeGreaterThanOrEqual(before);
        expect(since).toBeLessThanOrEqual(Date.now());

        held.resolve(respond({ activated: [ALREADY_F] }));
        expect(await screen.findByText("Switched on: Returns.")).toBeTruthy();
        // The steps and the log stay with the result.
        expect(shownProgress().getAttribute("data-running")).toBe("false");
        expect(Number(shownProgress().getAttribute("data-since"))).toBe(since);
        expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    });

    it("keeps the progress with the reason of a failed run, and a run after Back shows only its own progress", async () => {
        let runs = 0;
        mockApi(undefined, () => {
            runs += 1;
            if (runs === 1) {
                throw refuse(deliveryRefusal([busyLine("Safety net")]));
            }
            return respond(ACTIVATED);
        });
        renderWizard();
        await open();

        fireEvent.click(switchOnButton());
        await screen.findByText("The app cannot be delivered as asked:");
        // The progress shows the step that failed and the log next to the reason. A run that was
        // refused before it wrote anything is over too, so the progress stops waiting for it.
        expect(shownProgress().getAttribute("data-running")).toBe("false");
        const firstSince = Number(shownProgress().getAttribute("data-since"));

        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));
        expect(progress()).toBeNull();
        // The second run starts later than the first.
        await settle();

        fireEvent.click(switchOnButton());
        expect(await screen.findByText("Switched on: Invoicing.")).toBeTruthy();
        expect(Number(shownProgress().getAttribute("data-since"))).toBeGreaterThan(firstSince);
        expect(screen.queryByText("The app cannot be delivered as asked:")).toBeNull();
    });

    it("tells its host when the dialog opens and closes", async () => {
        mockApi();
        const onOpenChange = vi.fn<(open: boolean) => void>();
        renderWizard(onOpenChange);
        await open();

        fireEvent.click(switchOnButton());
        fireEvent.click(await screen.findByRole("button", { name: "Done" }));
        expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    });

    it("asks again for a choice it reviewed before it was closed", async () => {
        const api = mockApi();
        renderWizard();
        await open();
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));

        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(screen.queryByRole("dialog")).toBeNull();

        await open();
        // It opens with no choice.
        expect(isChecked("Invoicing")).toBe(false);
        await toggle("Invoicing");
        await waitFor(() => expect(switchOnButton().disabled).toBe(false));
        expect(readChoices(api)).toEqual([undefined, [INVOICING], [INVOICING]]);
    });
});
