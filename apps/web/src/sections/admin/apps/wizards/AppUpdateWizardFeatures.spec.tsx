import type { IApp, IAppReviewData } from "herp-types";
import type { AxiosResponse } from "axios";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../test/util/chips";
import { act, fireEvent, render, screen, waitFor, within } from "../../../../../test/util/test-utils";
import { type AppApiHandler, type IAppApiMock, deferred, mockAppApi, refuse, respond, reviewRoute } from "../../../../../test/util/appApiMock";
import {
    CUSTOMS, CUSTOMS_LINE, DEPOT, DEPOT_APP_ID, INVOICING, type IReviewAnswer, deliveryRefusal, depotReviewFor, reviewOf,
} from "../../../../../test/util/appReviewFixtures";
import { queryClient } from "../../../../utils/queryClient";
import AppUpdateWizard from "./AppUpdateWizard";

/**
 * @file Spec of the features in the update wizard of an app, with the real review and the real herp
 * Form. The Features section sits between the warning and the review. A feature new in the update
 * is an off checkbox without a "new" chip, installed and already there features are locked on, a
 * marked deleted one is locked off. Each choice reads its own review, and the run waits for the
 * answer of the current choice and posts it. Without a choice the review is read by its path alone
 * and the update posts no body. A refusal that lists problems says "Update not possible." with one
 * line per problem, also for a package without features. A check or another waiting version drops
 * the choice. Back and Next keep the switches and the choice, also after a refusal and after
 * another version started to wait on the review step, and Next asks a refused choice again. The
 * switches of the version before go at once when another version waits, and nothing is read once
 * no version waits. A version that starts to wait on the version step is read only once Next is
 * clicked.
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

vi.mock("./AppInstallProgress", () => ({ default: () => null }));

// Every bundle in these answers ships its bundle yml, so the directory is never asked.
vi.mock("../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => undefined, strictNameOf: () => undefined }),
}));

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const APP: IApp = {
    _hid: DEPOT_APP_ID, type: "app", bundle: DEPOT, name: "depot", label: "Depot", host: "depot", port: 6100, version: "1.0.0",
    installed: true, installedVersion: "1.0.0", managed: true,
};

const PENDING_PATH = `/apps/${DEPOT_APP_ID}/update`;
const REVIEW_PATH = `/apps/${DEPOT_APP_ID}/update/review`;
const CHECK_PATH = `/apps/${DEPOT_APP_ID}/update/check`;

/** A Depot review as an update answers it: the new version next to the installed one. */
const asUpdate = (review: IAppReviewData, version = "1.1.0"): IAppReviewData => ({ ...review, version, installedVersion: "1.0.0" });

/**
 * The update answers of Depot by choice, for the version that waits. Without a choice no feature
 * that is not there is selected, also not the one on by default: an update shows each of them off
 * and switchable. Customs desk is refused.
 */
const updateAnswersOf = (version: string): ReadonlyArray<IReviewAnswer> => [
    { choice: undefined, review: asUpdate(depotReviewFor([]), version) },
    { choice: [INVOICING], review: asUpdate(depotReviewFor([INVOICING]), version) },
    { choice: [CUSTOMS], refusal: deliveryRefusal([CUSTOMS_LINE]) },
];

/** The update answers of Depot while 1.1.0 waits. */
const UPDATE_ANSWERS = updateAnswersOf("1.1.0");

/** A line of a refused plan of a package without features: a core needs a bundle no app delivers. */
const CORE_LINE = "bundle \"depot\" needs bundle \"masterdata\", which is not installed — install \"Masterdata\" first";

/** The refusal of the update review when no version waits. */
const NOTHING_WAITS = "There is no newer version of this app to install.";

/**
 * The app api of the wizard: version 1.1.0 waits, a check finds `found`, and the review answers by
 * `review`, else with the Depot answers of the version that waits. The update answers with the
 * version that waits, unless `update` answers it.
 */
function mockServer({ review, found, update }: {
    review?: AppApiHandler;
    found?: string;
    update?: AppApiHandler;
} = {}): IAppApiMock & { wait: (version: string | undefined) => void } {
    let waiting: string | undefined = "1.1.0";
    const api = mockAppApi({
        get: {
            [PENDING_PATH]: () => respond(waiting ? { version: waiting } : { pending: false }),
            [REVIEW_PATH]: review ?? ((request) => {
                if (waiting === undefined) {
                    throw refuse(NOTHING_WAITS);
                }
                return reviewRoute(updateAnswersOf(waiting))(request);
            }),
        },
        post: {
            [CHECK_PATH]: () => {
                waiting = found ?? waiting;
                return respond({});
            },
            [PENDING_PATH]: update ?? (() => respond({ updated: true, version: waiting })),
        },
    });
    return { ...api, wait: (version: string | undefined) => { waiting = version; } };
}

/** Opens the wizard and goes on to the review step. */
const openReview = async () => {
    render(
        <QueryClientProvider client={queryClient}>
            <AppUpdateWizard appId={DEPOT_APP_ID} app={APP} />
        </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    await screen.findByText("1.1.0");
    fireEvent.click(button("Next"));
};

/** Lets the form run its effects: a re-seed, and an onChange that follows it. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

const button = (name: string): HTMLButtonElement => screen.getByRole("button", { name }) as HTMLButtonElement;
const box = (label: string): HTMLElement => screen.getByRole("checkbox", { name: label });
const isChecked = (label: string): boolean => box(label).getAttribute("aria-checked") === "true";
const isLocked = (label: string): boolean => box(label).getAttribute("aria-disabled") === "true";
/** The row of the feature with this label: its checkbox, chip and lines. */
const rowOf = (label: string): HTMLElement => box(label).closest("[data-look]") as HTMLElement;

/** Clicks the checkbox of a feature and lets the form report it. */
const click = async (label: string) => {
    fireEvent.click(box(label));
    await settle();
};

/** The choices the review was read with, in order: undefined for the path alone. */
const reviewChoices = (api: IAppApiMock): Array<Array<string> | undefined> => api.to("get", REVIEW_PATH).map(({ features }) => features);

/** Waits until the answer on screen belongs to the current choice. */
const untilRunnable = () => waitFor(() => expect(button("Run update").disabled).toBe(false));

/** Runs the update and waits for its result. */
const runUpdate = async () => {
    fireEvent.click(button("Run update"));
    await screen.findByText(/App updated to version\s+1\.\d\.0/);
};

/** Whether `first` comes before `second` in the document. */
const comesBefore = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** The lead and head of a refused delivery plan, as the alert shows them in one text. */
const UPDATE_REFUSED = "Update not possible. The app cannot be delivered as asked:";

// Each row mounts the real Form and the real review. On a busy machine a row can take longer than the
// default 5 s, and a row that times out inside act() leaves React's act scope open for the rows after it.
describe("AppUpdateWizard features", { timeout: 20_000 }, () => {
    it("reads the review of a package without features by its path alone, with 400 quiet, and posts the update without a body", async () => {
        const api = mockServer({ review: () => respond(asUpdate(reviewOf())) });
        await openReview();

        await screen.findByText("This app does not deliver anything.");
        expect(screen.queryByText("Features")).toBeNull();
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(api.to("get", REVIEW_PATH)).toEqual([{ method: "get", path: REVIEW_PATH, quietStatuses: [400], aborted: false }]);

        await runUpdate();
        expect(api.to("post", PENDING_PATH)).toEqual([{ method: "post", path: PENDING_PATH, aborted: false }]);
    });

    it("shows a new feature off and switchable without a 'new' chip, installed and already there features locked on, and a marked deleted one locked off", async () => {
        mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });

        const rows = ["Invoicing", "Tracking", "Supplier data", "Returns", "Archive"]
            .map((label) => ({ label, checked: isChecked(label), locked: isLocked(label), chips: chipTextsOf(rowOf(label)) }));
        expect(rows).toEqual([
            { label: "Invoicing", checked: false, locked: false, chips: [] },
            // On by default, but new in this update: off like every other new feature.
            { label: "Tracking", checked: false, locked: false, chips: [] },
            { label: "Supplier data", checked: true, locked: true, chips: ["Installed"] },
            { label: "Returns", checked: true, locked: true, chips: ["Already there"] },
            { label: "Archive", checked: false, locked: true, chips: ["Marked deleted"] },
        ]);
        // The configuration tree below marks new documents, the Features section marks no feature.
        const features = screen.getByText("Features");
        expect(within(features.parentElement as HTMLElement).queryByText(/^new$/i)).toBeNull();

        // The warning first, then the features, then the review.
        const warning = screen.getByText(/^An update cannot be undone\./);
        expect(comesBefore(warning, features)).toBe(true);
        expect(comesBefore(features, await screen.findByText("Requirements"))).toBe(true);
    });

    it("reads the review of a checked feature, holds the run until its answer is in, and posts the choice", async () => {
        const held = deferred<void>();
        const answers = reviewRoute(UPDATE_ANSWERS);
        const api = mockServer({ review: async (request) => {
            if (request.features?.length) {
                await held.promise;
            }
            return answers(request);
        } });
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();

        await click("Invoicing");

        expect(reviewChoices(api)).toEqual([undefined, [INVOICING]]);
        expect(button("Run update").disabled).toBe(true);
        expect(screen.queryByText("Requirements")).toBeNull();
        // The switches stay while the answer loads.
        expect(screen.getAllByRole("checkbox")).toHaveLength(8);
        expect(isChecked("Invoicing")).toBe(true);
        // The wait says what is being checked.
        expect(screen.getByText("Checking dependencies and possible conflicts…")).toBeTruthy();

        await act(async () => held.resolve());
        await untilRunnable();
        expect(screen.queryByText("Checking dependencies and possible conflicts…")).toBeNull();
        // The answer of the choice is on screen: Ledger comes with Invoicing.
        expect(chipTextsOf(rowOf("Ledger"))).toEqual(["Needed"]);
        expect(screen.getByText("Requirements")).toBeTruthy();

        await runUpdate();
        expect(api.to("post", PENDING_PATH).map(({ body }) => body)).toEqual([{ features: [INVOICING] }]);
    });

    it("shows the cached answer without a choice when the feature is unchecked again, and posts the update without a body", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await click("Invoicing");
        await untilRunnable();

        await click("Invoicing");

        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING]]);
        expect([isChecked("Invoicing"), isChecked("Ledger"), isLocked("Ledger")]).toEqual([false, false, false]);

        await runUpdate();
        expect(api.to("post", PENDING_PATH)).toEqual([{ method: "post", path: PENDING_PATH, aborted: false }]);
    });

    it("shows a refused choice as 'Update not possible.' with its lines, keeps the switches and holds the run", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Customs desk" });
        await untilRunnable();

        await click("Customs desk");

        expect(await screen.findByText(UPDATE_REFUSED)).toBeTruthy();
        expect(screen.getByText(CUSTOMS_LINE).closest("li")).toBeTruthy();
        expect(screen.queryByText(/could not be read/)).toBeNull();
        expect(screen.getAllByRole("checkbox")).toHaveLength(8);
        expect(isChecked("Customs desk")).toBe(true);
        expect(screen.queryByText("Requirements")).toBeNull();
        expect(button("Run update").disabled).toBe(true);
        // The refusal is asked once.
        expect(reviewChoices(api)).toEqual([undefined, [CUSTOMS]]);
    });

    it("shows a plan refusal of a package without features as 'Update not possible.' with its lines too", async () => {
        const api = mockServer({ review: () => {
            throw refuse(deliveryRefusal([CORE_LINE]));
        } });
        await openReview();

        expect(await screen.findByText(UPDATE_REFUSED)).toBeTruthy();
        expect(screen.getByText(CORE_LINE).closest("li")).toBeTruthy();
        expect(screen.queryByText(/could not be read/)).toBeNull();
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(button("Run update").disabled).toBe(true);
        expect(reviewChoices(api)).toEqual([undefined]);
    });

    it("drops the choice after a check that finds another version, and reads its review by the path alone", async () => {
        const api = mockServer({ found: "1.2.0" });
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await click("Invoicing");
        await untilRunnable();

        fireEvent.click(button("Back"));
        fireEvent.click(button("Check for a new version"));
        await screen.findByText("1.2.0");
        fireEvent.click(button("Next"));

        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();
        // No review is read while the check runs.
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING], undefined]);
        expect(isChecked("Invoicing")).toBe(false);

        await runUpdate();
        expect(api.to("post", PENDING_PATH)).toEqual([{ method: "post", path: PENDING_PATH, aborted: false }]);
    });

    it("drops the choice when another version starts to wait while the review is open, and reads its review by the path alone", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await click("Invoicing");
        await untilRunnable();

        api.wait("1.2.0");
        await act(() => queryClient.invalidateQueries([PENDING_PATH]));
        await settle();

        await untilRunnable();
        // The form takes the new answer in its effects.
        await settle();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING], undefined]);
        expect(isChecked("Invoicing")).toBe(false);
    });

    it("reads no review once no version waits any more", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();

        api.wait(undefined);
        await act(() => queryClient.invalidateQueries([PENDING_PATH]));
        await settle();
        await settle();

        expect(reviewChoices(api)).toEqual([undefined]);
        expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    });

    it("shows no switches of the version before while the review of another waiting version loads or is refused", async () => {
        const held = deferred<void>();
        const answers = reviewRoute(UPDATE_ANSWERS);
        let newer = false;
        const api = mockServer({ review: async (request) => {
            if (!newer) {
                return answers(request);
            }
            await held.promise;
            throw refuse(deliveryRefusal([CORE_LINE]));
        } });
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();

        newer = true;
        api.wait("1.2.0");
        await act(() => queryClient.invalidateQueries([PENDING_PATH]));
        await settle();
        // The review of 1.2.0 loads.
        expect(reviewChoices(api)).toEqual([undefined, undefined]);
        expect(screen.queryAllByRole("checkbox")).toHaveLength(0);

        held.resolve();
        expect(await screen.findByText(UPDATE_REFUSED)).toBeTruthy();
        await settle();
        expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
        expect(button("Run update").disabled).toBe(true);
    });

    it("drops the choice when the wizard closes, and reads the next review by the path alone once Next is clicked", async () => {
        const api = mockServer({ update: () => {
            throw refuse("The migration failed.");
        } });
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await click("Invoicing");
        await untilRunnable();
        fireEvent.click(button("Run update"));
        await screen.findByText("The migration failed.");

        fireEvent.click(button("Close"));
        fireEvent.click(screen.getByRole("button", { name: "Update" }));
        await screen.findByText("1.1.0");
        await settle();
        // The version step reads no review.
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING]]);

        fireEvent.click(button("Next"));
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING], undefined]);
        expect(isChecked("Invoicing")).toBe(false);
    });

    it("after a refused choice, Back and Next keep the switches and the choice, and Next asks the refused choice again", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Customs desk" });
        await click("Customs desk");
        await screen.findByText(UPDATE_REFUSED);

        fireEvent.click(button("Back"));
        await settle();
        fireEvent.click(button("Next"));
        await settle();

        expect(screen.getAllByRole("checkbox")).toHaveLength(8);
        expect(isChecked("Customs desk")).toBe(true);
        expect(screen.getByText(UPDATE_REFUSED)).toBeTruthy();
        expect(reviewChoices(api)).toEqual([undefined, [CUSTOMS], [CUSTOMS]]);

        // Switching back shows the answer without a choice again, and the update can run.
        await click("Customs desk");
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [CUSTOMS], [CUSTOMS]]);
    });

    it("after another version starts to wait on the review step, a refused choice, Back and Next keep the switches and the choice, and Next asks it again", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Customs desk" });
        await untilRunnable();

        api.wait("1.2.0");
        await act(() => queryClient.invalidateQueries([PENDING_PATH]));
        await settle();
        await untilRunnable();
        await settle();

        await click("Customs desk");
        await screen.findByText(UPDATE_REFUSED);

        fireEvent.click(button("Back"));
        await settle();
        fireEvent.click(button("Next"));
        await settle();

        expect(screen.getAllByRole("checkbox")).toHaveLength(8);
        expect(isChecked("Customs desk")).toBe(true);
        expect(screen.getByText(UPDATE_REFUSED)).toBeTruthy();
        // The refusal is asked once, and once more on Next.
        expect(reviewChoices(api)).toEqual([undefined, undefined, [CUSTOMS], [CUSTOMS]]);
    });

    it("reads no review when another version starts to wait while the version step is open again, until Next is clicked", async () => {
        const api = mockServer();
        await openReview();
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await click("Invoicing");
        await untilRunnable();

        fireEvent.click(button("Back"));
        await settle();
        api.wait("1.2.0");
        await act(() => queryClient.invalidateQueries([PENDING_PATH]));
        await screen.findByText("1.2.0");
        await settle();
        // The version step reads no review of the new version.
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING]]);

        fireEvent.click(button("Next"));
        await screen.findByRole("checkbox", { name: "Invoicing" });
        await untilRunnable();
        expect(reviewChoices(api)).toEqual([undefined, [INVOICING], undefined]);
        expect(isChecked("Invoicing")).toBe(false);
    });
});
