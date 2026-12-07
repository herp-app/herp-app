import type { IAppReviewData, IAppReviewFeature } from "herp-types";
import type { IAppReview } from "../../shared/useAppReview";
import { AxiosError } from "axios";
import { describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../../test/util/chips";
import { fireEvent, render, screen, within } from "../../../../../../test/util/test-utils";
import { respond } from "../../../../../../test/util/appApiMock";
import {
    ALREADY_F, DELETED_F, DEPOT, DEPOT_APP_ID, HELD_F, HELD_LINE, INSTALLED_F, LEDGER, TRACKING, depotReviewFor, featureOf, reviewOf,
} from "../../../../../../test/util/appReviewFixtures";
import AppManageFeatures from "./AppManageFeatures";

/**
 * @file Spec of the Features tab on the page of an installed app. Like the other tabs it frames
 * its content in a card, titled Features with the icon of the tab. It lists every feature of the
 * package with the state the review without a choice gives it: the chip of that state, "Off" for a
 * feature the operator can switch on, the description, what needs it, and for a feature that stays
 * off why it does. It has no switches. Its button opens the activation wizard only when a feature
 * can be switched on or taken over, and the wizard stays while its dialog is open, so the result of
 * a run stays on screen when the answer read after it changes. When the server cannot answer (an
 * update waits, the app cannot be reached), the tab says why, as information, and shows no
 * features, no button and no spinner, also when an earlier answer is kept. Until the first answer
 * is in, it shows a spinner.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The wizard has its own spec. Here it is the button that opens it, and a button that closes its dialog.
vi.mock("../../wizards/FeatureActivationWizard", () => ({
    default: ({ appId, onOpenChange }: { appId: string; onOpenChange?: (open: boolean) => void }) => (
        <>
            <button data-app={appId} onClick={() => onOpenChange?.(true)}>Switch on features</button>
            <button onClick={() => onOpenChange?.(false)}>Close the wizard</button>
        </>
    ),
}));

/** A Depot answer with one feature changed. */
function withFeature(review: IAppReviewData, hid: string, parts: Partial<IAppReviewFeature>): IAppReviewData {
    return { ...review, features: (review.features ?? []).map((feature) => (feature.hid === hid ? { ...feature, ...parts } : feature)) };
}

/**
 * The answer without a choice for an installed Depot: Supplier data is installed, Returns is
 * already there and needs Ledger, so Ledger comes with it. Notes stays off, Archive is marked
 * deleted, and Invoicing, Customs desk and Tracking can be switched on.
 */
const CARD_ANSWER = withFeature(depotReviewFor([]), LEDGER, { selected: true, requiredBy: [ALREADY_F] });

/** The labels of the Depot features in package order. */
const LABELS = ["Invoicing", "Ledger", "Customs desk", "Tracking", "Supplier data", "Returns", "Notes", "Archive"];

/** The review read with this answer on screen. */
const answered = (shown: IAppReviewData): IAppReview => ({ shown, current: true, loading: false, askAgain: () => undefined });

/** A refused read, as the server answers it, with the answer of an earlier read still kept. */
function refused(message: string, status: number, shown?: IAppReviewData): IAppReview {
    const code = status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST;
    return {
        ...(shown ? { shown } : {}),
        current: false,
        loading: false,
        error: new AxiosError<{ message: string }>(`Request failed with status code ${status}`, code, undefined, undefined, respond({ message }, status)),
        askAgain: () => undefined,
    };
}

const renderCard = (review: IAppReview) => render(<AppManageFeatures appId={DEPOT_APP_ID} review={review} />);

/** The row of the feature with this label: its chip and its lines. */
const rowOf = (label: string): HTMLElement => screen.getByText(label, { exact: true }).closest("[data-look]") as HTMLElement;

describe("AppManageFeatures", () => {
    it("shows each feature in package order with the chip of its state, and Off for one that can be switched on", () => {
        renderCard(answered(CARD_ANSWER));

        // The card of the tab: its title and the icon of the tab.
        expect(screen.getByRole("heading", { name: "Features" })).toBeTruthy();
        expect(screen.getByText("toggle_on")).toBeTruthy();
        expect(LABELS.map((label) => ({ label, chips: chipTextsOf(rowOf(label)) }))).toEqual([
            { label: "Invoicing", chips: ["Off"] },
            { label: "Ledger", chips: ["Needed"] },
            { label: "Customs desk", chips: ["Off"] },
            { label: "Tracking", chips: ["Off"] },
            { label: "Supplier data", chips: ["Installed"] },
            { label: "Returns", chips: ["Already there"] },
            { label: "Notes", chips: ["Stays off"] },
            { label: "Archive", chips: ["Marked deleted"] },
        ]);
        const rows = Array.from(document.querySelectorAll("[data-look]"));
        expect(rows.map((row) => row.getAttribute("data-look"))).toEqual([
            "switchable", "needed", "switchable", "switchable", "installed", "alreadyThere", "staysOff", "markedDeleted",
        ]);
        // The card lists states only: it has no switches.
        expect(screen.queryByRole("checkbox")).toBeNull();
    });

    it("shows the description of a feature and what needs it", () => {
        renderCard(answered(CARD_ANSWER));

        expect(within(rowOf("Supplier data")).getByText("Supplier specific order data")).toBeTruthy();
        expect(within(rowOf("Invoicing")).getByText("Invoices for shipments")).toBeTruthy();
        expect(within(rowOf("Ledger")).getByText("Needed by Returns")).toBeTruthy();
    });

    it("shows why a feature stays off, and no requirement lines for the other features", () => {
        renderCard(answered(CARD_ANSWER));

        expect(within(rowOf("Notes")).getByText(`Needs Catalog · ${HELD_LINE}`)).toBeTruthy();
        // Invoicing needs Billing and Ledger, Supplier data needs Masterdata: the card does not list them.
        expect(within(rowOf("Invoicing")).queryByText(/^Needs /)).toBeNull();
        expect(within(rowOf("Supplier data")).queryByText(/^Needs /)).toBeNull();
        expect(screen.getAllByText(/^Needs /)).toHaveLength(1);
    });

    it("offers the activation when a feature can be switched on", () => {
        renderCard(answered(reviewOf({
            features: [
                featureOf({ hid: INSTALLED_F, bundle: DEPOT, name: "supplierData", label: "Supplier data", state: "installed", selected: true }),
                featureOf({ hid: TRACKING, bundle: DEPOT, name: "tracking", label: "Tracking" }),
            ],
        })));

        expect(screen.getByRole("button", { name: "Switch on features" }).getAttribute("data-app")).toBe(DEPOT_APP_ID);
    });

    it("offers the activation when a feature that is already there can be taken over", () => {
        renderCard(answered(reviewOf({
            features: [
                featureOf({ hid: INSTALLED_F, bundle: DEPOT, name: "supplierData", label: "Supplier data", state: "installed", selected: true }),
                featureOf({ hid: ALREADY_F, bundle: DEPOT, name: "returns", label: "Returns", state: "alreadyThere", selected: true }),
            ],
        })));

        expect(screen.getByRole("button", { name: "Switch on features" })).toBeTruthy();
    });

    it("offers no activation when nothing can be switched on or taken over", () => {
        // Needed, installed, stays off and marked deleted: none of them can be chosen.
        renderCard(answered(reviewOf({
            features: [
                featureOf({ hid: LEDGER, bundle: DEPOT, name: "ledger", label: "Ledger", selected: true, requiredBy: [INSTALLED_F] }),
                featureOf({ hid: INSTALLED_F, bundle: DEPOT, name: "supplierData", label: "Supplier data", state: "installed", selected: true }),
                featureOf({ hid: HELD_F, bundle: DEPOT, name: "notes", label: "Notes", state: "alreadyThere" }),
                featureOf({ hid: DELETED_F, bundle: DEPOT, name: "archive", label: "Archive", state: "markedDeleted" }),
            ],
        })));

        expect(["Ledger", "Supplier data", "Notes", "Archive"].map((label) => chipTextsOf(rowOf(label)))).toEqual([
            ["Needed"], ["Installed"], ["Stays off"], ["Marked deleted"],
        ]);
        expect(screen.queryByRole("button", { name: "Switch on features" })).toBeNull();
    });

    it("keeps the wizard while its dialog is open, also when the answer after the run leaves nothing to switch on", () => {
        const { rerender } = renderCard(answered(CARD_ANSWER));
        fireEvent.click(screen.getByRole("button", { name: "Switch on features" }));

        // The run switched on the rest: the page reads the answer again.
        const allOn = reviewOf({
            features: [featureOf({ hid: INSTALLED_F, bundle: DEPOT, name: "supplierData", label: "Supplier data", state: "installed", selected: true })],
        });
        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={answered(allOn)} />);
        expect(screen.getByRole("button", { name: "Switch on features" })).toBeTruthy();
        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={refused("Refused", 400)} />);
        expect(screen.getByRole("button", { name: "Switch on features" })).toBeTruthy();

        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={answered(allOn)} />);
        fireEvent.click(screen.getByRole("button", { name: "Close the wizard" }));
        expect(screen.queryByRole("button", { name: "Switch on features" })).toBeNull();
    });

    it("says why the server cannot answer, as information, with no features, no button and no spinner", () => {
        const waiting = "The package of this app no longer matches what was installed: version 1.2.0 is waiting. Please update first: the update review offers its features.";
        const { rerender } = renderCard(refused(waiting, 400));

        expect(screen.getByRole("status").textContent).toContain(waiting);
        expect(screen.queryByRole("progressbar")).toBeNull();

        // A read again after an earlier answer: the answer is kept, but the refusal wins.
        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={refused(waiting, 400, CARD_ANSWER)} />);
        expect(screen.getByRole("status").textContent).toContain(waiting);
        expect(screen.queryByText("Invoicing")).toBeNull();
        expect(screen.queryByRole("button", { name: "Switch on features" })).toBeNull();

        const unreachable = "The app \"Depot\" cannot be reached.";
        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={refused(unreachable, 503)} />);
        expect(screen.getByRole("status").textContent).toContain(unreachable);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("progressbar")).toBeNull();

        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={refused(unreachable, 503, CARD_ANSWER)} />);
        expect(screen.getByRole("status").textContent).toContain(unreachable);
        expect(screen.queryByText("Invoicing")).toBeNull();
        expect(screen.queryByRole("button", { name: "Switch on features" })).toBeNull();
        expect(screen.queryByRole("progressbar")).toBeNull();
    });

    it("shows a spinner until the first answer is in", () => {
        const { rerender } = renderCard({ current: false, loading: true, askAgain: () => undefined });

        expect(screen.getByText("Features")).toBeTruthy();
        expect(screen.getByRole("progressbar")).toBeTruthy();

        rerender(<AppManageFeatures appId={DEPOT_APP_ID} review={answered(CARD_ANSWER)} />);
        expect(screen.queryByRole("progressbar")).toBeNull();
        expect(screen.getByText("Invoicing")).toBeTruthy();
    });
});
