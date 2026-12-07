import type { IAppReviewData } from "herp-types";
import { useCallback, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../../test/util/chips";
import { act, fireEvent, render, screen, within } from "../../../../../../test/util/test-utils";
import {
    DEPOT, HELD_LINE, INVOICING, LEDGER, TRACKING, depotReviewFor, reviewOf,
} from "../../../../../../test/util/appReviewFixtures";
import ReviewFeatures from "./ReviewFeatures";

/**
 * @file Spec of the Features section of the install, update and activation reviews, with the real
 * herp Form. One checkbox per feature of the answer, in package order, named by its label, with
 * its technical name and description. A row the operator cannot change is disabled and says why
 * with a chip and its lines: installed, already there, needed by another unit, stays off, marked
 * deleted. A switchable row has no chip at all. Each requirement of a feature is a line. A click
 * reports the choice once: the sorted hids of the switchable rows that are on. A new answer
 * re-seeds the form, and the form sending its values again after that never reports a choice by
 * itself.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

type ChoiceSpy = (chosen: Array<string>) => void;

/** A wizard as the section sees it: it keeps the operator's choice, and the spec gives the answers. */
function Host({ review, onChoice }: { review: IAppReviewData | undefined; onChoice: ChoiceSpy }) {
    const [chosen, setChosen] = useState<Array<string> | undefined>(undefined);
    const choose = useCallback((next: Array<string>) => {
        onChoice(next);
        setChosen(next);
    }, [onChoice]);
    return <ReviewFeatures review={review} chosen={chosen} onChoice={choose} />;
}

/** Renders the section in a host that keeps the choice. `answer` gives the host the next answer. */
function renderHost(review: IAppReviewData | undefined) {
    const onChoice = vi.fn<ChoiceSpy>();
    const view = render(<Host review={review} onChoice={onChoice} />);
    const answer = (next: IAppReviewData | undefined) => view.rerender(<Host review={next} onChoice={onChoice} />);
    return { onChoice, answer };
}

/** Lets the form run its effects: a re-seed, and an onChange that follows it. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

const box = (label: string): HTMLElement => screen.getByRole("checkbox", { name: label });
const isChecked = (label: string): boolean => box(label).getAttribute("aria-checked") === "true";
const isLocked = (label: string): boolean => box(label).getAttribute("aria-disabled") === "true";

/** The row of the feature with this label: its checkbox, technical name, chip and lines. */
const rowOf = (label: string): HTMLElement => box(label).closest("[data-look]") as HTMLElement;

/** Every chip a row shows, also one with a text no row expects. */
const chipsOf = (label: string): Array<string> => chipTextsOf(rowOf(label));

/** Whether `first` comes before `second` in the document. */
const comesBefore = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** A Depot answer with one feature changed. */
function withFeature(review: IAppReviewData, hid: string, parts: Record<string, unknown>): IAppReviewData {
    return { ...review, features: (review.features ?? []).map((feature) => (feature.hid === hid ? { ...feature, ...parts } : feature)) };
}

describe("ReviewFeatures", () => {
    it("shows one checkbox per feature in package order, named by its label, with its name and description, preset from the answer", async () => {
        renderHost(depotReviewFor(undefined));

        expect(await screen.findByText("Features")).toBeTruthy();
        const order = ["Invoicing", "Ledger", "Customs desk", "Tracking", "Supplier data", "Returns", "Notes", "Archive"];
        order.slice(1).forEach((label, index) => expect(comesBefore(box(order[index]), box(label))).toBe(true));
        expect(screen.getAllByRole("checkbox")).toHaveLength(order.length);

        // Tracking is on by default, Supplier data is installed, Returns is already there.
        expect(order.filter(isChecked)).toEqual(["Tracking", "Supplier data", "Returns"]);
        expect(within(rowOf("Supplier data")).getByText("supplierData")).toBeTruthy();
        expect(within(rowOf("Supplier data")).getByText("Supplier specific order data")).toBeTruthy();
        expect(within(rowOf("Invoicing")).getByText("invoicing")).toBeTruthy();
        expect(within(rowOf("Invoicing")).getByText("Invoices for shipments")).toBeTruthy();
    });

    it("shows the technical name only when it differs from the label", async () => {
        renderHost(withFeature(depotReviewFor(undefined), TRACKING, { name: "Tracking" }));

        await screen.findByRole("checkbox", { name: "Tracking" });
        expect(within(rowOf("Tracking")).getAllByText("Tracking")).toHaveLength(1);
        expect(within(rowOf("Customs desk")).getByText("customsDesk")).toBeTruthy();
    });

    it("follows the operator's choice for the switchable rows and the answer for the locked ones", async () => {
        render(<ReviewFeatures review={depotReviewFor(undefined)} chosen={[INVOICING]} onChoice={vi.fn<ChoiceSpy>()} />);

        await screen.findByRole("checkbox", { name: "Invoicing" });
        expect(isChecked("Invoicing")).toBe(true);
        // On by default, but not in the choice.
        expect(isChecked("Tracking")).toBe(false);
        expect(isChecked("Supplier data")).toBe(true);
        expect(isChecked("Returns")).toBe(true);
    });

    it("locks installed, already there and needed rows on, and stays off and marked deleted rows off, each with its chip", async () => {
        render(<ReviewFeatures review={depotReviewFor([INVOICING])} chosen={[INVOICING]} onChoice={vi.fn<ChoiceSpy>()} />);
        await screen.findByRole("checkbox", { name: "Invoicing" });

        const rows = ["Invoicing", "Ledger", "Customs desk", "Tracking", "Supplier data", "Returns", "Notes", "Archive"]
            .map((label) => ({ label, checked: isChecked(label), locked: isLocked(label), chips: chipsOf(label) }));
        expect(rows).toEqual([
            { label: "Invoicing", checked: true, locked: false, chips: [] },
            { label: "Ledger", checked: true, locked: true, chips: ["Needed"] },
            { label: "Customs desk", checked: false, locked: false, chips: [] },
            { label: "Tracking", checked: false, locked: false, chips: [] },
            { label: "Supplier data", checked: true, locked: true, chips: ["Installed"] },
            { label: "Returns", checked: true, locked: true, chips: ["Already there"] },
            { label: "Notes", checked: false, locked: true, chips: ["Stays off"] },
            { label: "Archive", checked: false, locked: true, chips: ["Marked deleted"] },
        ]);
        expect(within(rowOf("Ledger")).getByText("Needed by Invoicing")).toBeTruthy();
        expect(within(rowOf("Archive")).getByText("Its feature yml is marked deleted on this instance.")).toBeTruthy();
        expect(within(rowOf("Notes")).getByText(`Needs Catalog · ${HELD_LINE}`).getAttribute("data-color")).toBe("warning");
    });

    it("names a feature that needs it by its label and a core by its bundle", async () => {
        render(<ReviewFeatures
            review={withFeature(depotReviewFor([INVOICING]), LEDGER, { requiredBy: [INVOICING, DEPOT] })}
            chosen={[INVOICING]}
            onChoice={vi.fn<ChoiceSpy>()}
        />);

        await screen.findByRole("checkbox", { name: "Ledger" });
        expect(within(rowOf("Ledger")).getByText("Needed by Invoicing, Depot")).toBeTruthy();
    });

    it("words each requirement of a feature in its row", async () => {
        render(<ReviewFeatures review={depotReviewFor([INVOICING])} chosen={[INVOICING]} onChoice={vi.fn<ChoiceSpy>()} />);
        await screen.findByRole("checkbox", { name: "Invoicing" });

        expect(within(rowOf("Invoicing")).getByText("Needs Billing · switched on in Safety net")).toBeTruthy();
        expect(within(rowOf("Invoicing")).getByText("Needs Ledger · switched on with it")).toBeTruthy();
        expect(within(rowOf("Supplier data")).getByText("Needs Masterdata · installed")).toBeTruthy();
        expect(within(rowOf("Customs desk")).getByText("Needs Customs · from another installed app")).toBeTruthy();
        expect(within(rowOf("Notes")).getByText(`Needs Catalog · ${HELD_LINE}`)).toBeTruthy();
        expect(within(rowOf("Tracking")).queryByText(/^Needs/)).toBeNull();
    });

    it("reports a click on a switchable feature once, with the sorted switchable hids that are on, and ignores a locked row", async () => {
        const { onChoice } = renderHost(depotReviewFor(undefined));
        await screen.findByRole("checkbox", { name: "Invoicing" });

        fireEvent.click(box("Invoicing"));
        await settle();
        expect(onChoice.mock.calls).toEqual([[[INVOICING, TRACKING].sort()]]);

        fireEvent.click(box("Supplier data"));
        await settle();
        expect(onChoice).toHaveBeenCalledTimes(1);
        expect(isChecked("Supplier data")).toBe(true);
    });

    it("locks a needed feature on from the next answer without a second report, and frees it again when its requirer is unchecked", async () => {
        const { onChoice, answer } = renderHost(depotReviewFor(undefined));
        await screen.findByRole("checkbox", { name: "Invoicing" });

        fireEvent.click(box("Invoicing"));
        await settle();
        expect(onChoice.mock.calls).toEqual([[[INVOICING, TRACKING].sort()]]);

        // The answer to Invoicing and Tracking: Ledger comes with Invoicing.
        answer(depotReviewFor([INVOICING, TRACKING]));
        await settle();
        expect([isChecked("Ledger"), isLocked("Ledger"), chipsOf("Ledger")]).toEqual([true, true, ["Needed"]]);
        expect(onChoice).toHaveBeenCalledTimes(1);

        fireEvent.click(box("Invoicing"));
        await settle();
        expect(onChoice.mock.calls[1]).toEqual([[TRACKING]]);

        // The answer to Tracking alone is the answer without a choice: Tracking is on by default.
        answer(depotReviewFor(undefined));
        await settle();
        expect([isChecked("Ledger"), isLocked("Ledger"), chipsOf("Ledger")]).toEqual([false, false, []]);
        expect([isChecked("Invoicing"), isChecked("Tracking")]).toEqual([false, true]);
        expect(onChoice).toHaveBeenCalledTimes(2);

        fireEvent.click(box("Ledger"));
        await settle();
        expect(onChoice.mock.calls[2]).toEqual([[LEDGER, TRACKING].sort()]);
    });

    it("re-seeds from the answer when the host drops its choice, without reporting one", async () => {
        const onChoice = vi.fn<ChoiceSpy>();
        const view = render(<ReviewFeatures review={depotReviewFor(undefined)} chosen={undefined} onChoice={onChoice} />);
        await screen.findByRole("checkbox", { name: "Invoicing" });

        fireEvent.click(box("Invoicing"));
        await settle();
        view.rerender(<ReviewFeatures review={depotReviewFor([INVOICING, TRACKING])} chosen={[INVOICING, TRACKING]} onChoice={onChoice} />);
        await settle();
        expect(onChoice).toHaveBeenCalledTimes(1);

        view.rerender(<ReviewFeatures review={depotReviewFor(undefined)} chosen={undefined} onChoice={onChoice} />);
        await settle();
        expect([isChecked("Invoicing"), isChecked("Ledger"), isLocked("Ledger"), isChecked("Tracking")]).toEqual([false, false, false, true]);
        expect(onChoice).toHaveBeenCalledTimes(1);
    });

    it("shows a feature new in an update off and switchable, without a 'new' chip", async () => {
        // An update answers every feature that is not there as off and not selected, also one on by default.
        // The core does not know which features the installed version offered, so nothing is marked new.
        renderHost({ ...depotReviewFor([]), version: "1.1.0", installedVersion: "1.0.0" });
        await screen.findByRole("checkbox", { name: "Tracking" });

        expect([isChecked("Tracking"), isLocked("Tracking"), chipsOf("Tracking")]).toEqual([false, false, []]);
        expect(screen.queryByText(/^new$/i)).toBeNull();
    });

    it("shows nothing without features", () => {
        const { container } = render(<ReviewFeatures review={reviewOf({})} chosen={undefined} onChoice={vi.fn<ChoiceSpy>()} />);
        expect(container.textContent).toBe("");
        expect(screen.queryByRole("checkbox")).toBeNull();

        const empty = render(<ReviewFeatures review={undefined} chosen={undefined} onChoice={vi.fn<ChoiceSpy>()} />);
        expect(empty.container.textContent).toBe("");
    });
});
