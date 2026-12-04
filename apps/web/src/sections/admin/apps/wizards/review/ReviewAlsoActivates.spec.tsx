import type { IAppReviewData } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { chipTextsOf } from "../../../../../../test/util/chips";
import { render, screen, within } from "../../../../../../test/util/test-utils";
import {
    BILLING, DEPOT, INVOICE_NO, INVOICING, MASTERDATA, SAFETY, SAFETY_CUSTOMS,
    changesFor, coActivationOf, depotReviewFor, featureOf, reviewOf,
} from "../../../../../../test/util/appReviewFixtures";
import ReviewAlsoActivates from "./ReviewAlsoActivates";

/**
 * @file Spec of the features a run also switches on in other installed apps. Each other app is one
 * block, in the order of the answer: its label and version, the units of the run that need it, the
 * features it switches on there, and a configuration tree of its own. That tree counts only the
 * changes of the other app, also when the reviewed package has a document with the same hid, and
 * a row a feature delivers carries the feature's label, a core row none. Without such apps the
 * section is not there.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// Every bundle in these answers ships its bundle yml, so the directory is never asked.
vi.mock("../../../../../utils/useBundleDirectory", () => ({
    default: () => ({ ready: true, nameOf: () => undefined, strictNameOf: () => undefined }),
}));

/** A feature of Safety net that is installed: the run does not switch it on. */
const ALARMS = "Feature.6b10a9f38f5e133c0317534d";
/** The app that delivers Masterdata. */
const MASTERDATA_APP_ID = "App.6b10a9f3db97b66ab29dbe1f";
/** A feature of Masterdata that Billing of Safety net needs. */
const PRICE_LISTS = "Feature.6b10a9f32e73f6ae6f84b4ba";

/** Masterdata switches on its price lists, because Billing of Safety net needs them. */
const MASTERDATA_PRICE_LISTS = coActivationOf({
    app: MASTERDATA_APP_ID,
    label: "Masterdata",
    version: "2.0.0",
    neededBy: [BILLING],
    features: [featureOf({ hid: PRICE_LISTS, bundle: MASTERDATA, name: "priceLists", label: "Price lists", selected: true })],
    configurations: [
        { _hid: MASTERDATA, type: "bundle", name: "masterdata", label: "Masterdata" },
        { _hid: PRICE_LISTS, type: "feature", bundle: MASTERDATA, name: "priceLists", label: "Price lists" },
    ],
    changes: [{ kind: "unchanged" }],
});

const renderAlso = (review: IAppReviewData) => render(<ReviewAlsoActivates review={review} />);

/** The block of the other app whose heading is this text. */
const blockOf = (heading: string): HTMLElement => screen.getByText(heading).closest("[data-app]") as HTMLElement;

/** The texts of a block outside its configuration tree: its heading lines and the features it switches on. */
const textsOutsideTree = (block: HTMLElement): Array<string> =>
    within(block).getAllByText(/.+/).filter((element) => element.closest("li") === null && element.closest("h6") === null)
        .map((element) => element.textContent ?? "");

/** The list row that holds this text. */
const rowOf = (scope: HTMLElement, text: string): HTMLElement => within(scope).getByText(text).closest("li") as HTMLElement;

/** Whether `first` comes before `second` in the document. */
const comesBefore = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("ReviewAlsoActivates", () => {
    it("names the other app with its version, the units that need it and the features it switches on", () => {
        renderAlso(depotReviewFor([INVOICING]));

        expect(screen.getByText("Also switches on in other apps")).toBeTruthy();
        const block = blockOf("Safety net 1.4.0");
        expect(textsOutsideTree(block).slice(0, 3)).toEqual(["Safety net 1.4.0", "· Needed by Invoicing", "Billing"]);
        expect(within(block).getByText("Following configuration")).toBeTruthy();
    });

    it("lists only the features it switches on, not an installed one nor one that stays off", () => {
        const review = depotReviewFor([INVOICING]);
        const [safety] = review.alsoActivates ?? [];
        renderAlso({
            ...review,
            alsoActivates: [{
                ...safety,
                features: [
                    ...safety.features,
                    featureOf({ hid: ALARMS, bundle: SAFETY, name: "alarms", label: "Alarms", state: "installed", selected: true }),
                    featureOf({ hid: SAFETY_CUSTOMS, bundle: SAFETY, name: "customs", label: "Customs" }),
                ],
            }],
        });

        const block = blockOf("Safety net 1.4.0");
        expect(textsOutsideTree(block).slice(0, 3)).toEqual(["Safety net 1.4.0", "· Needed by Invoicing", "Billing"]);
        expect(within(block).queryByText(/Alarms/)).toBeNull();
        expect(within(block).queryByText(/Customs/)).toBeNull();
    });

    it("counts only the changes of the other app in its tree, also when the package has a document with the same hid", () => {
        const review = depotReviewFor([INVOICING]);
        // The package also delivers the invoice number of Safety net, and would change it.
        const shared = { _hid: INVOICE_NO, type: "field", bundle: SAFETY, fieldType: "string", name: "invoiceNo", label: "Invoice number" };
        const configurations = [...(review.configurations ?? []), shared];
        renderAlso({ ...review, configurations, changes: [...(review.changes ?? []), ...changesFor([shared], [{ kind: "update" }])] });

        const block = blockOf("Safety net 1.4.0");
        // Once as the top line of its tree and once as the summary of the Safety net bundle.
        expect(within(block).getAllByText("2 new · 1 unchanged")).toHaveLength(2);
        expect(within(block).queryByText(/\d+ changed/)).toBeNull();
        expect(within(rowOf(block, "Invoice number")).getByText("new")).toBeTruthy();
    });

    it("gives the rows a feature of the other app delivers a chip with the feature's label", () => {
        renderAlso(depotReviewFor([INVOICING]));

        const block = blockOf("Safety net 1.4.0");
        expect(chipTextsOf(rowOf(block, "Invoice number"))).toEqual(["Billing", "new", "field"]);
        // The bundle yml of Safety net belongs to its core: no feature chip.
        expect(chipTextsOf(rowOf(block, "Safety net"))).toEqual(["unchanged", "bundle"]);
    });

    it("keeps the order of the answer and names a unit of another app by its app", () => {
        const review = depotReviewFor([INVOICING]);
        renderAlso({ ...review, alsoActivates: [MASTERDATA_PRICE_LISTS, ...(review.alsoActivates ?? [])] });

        const masterdata = blockOf("Masterdata 2.0.0");
        const safety = blockOf("Safety net 1.4.0");
        expect(comesBefore(masterdata, safety)).toBe(true);
        expect(textsOutsideTree(masterdata).slice(0, 3)).toEqual(["Masterdata 2.0.0", "· Needed by Safety net › Billing", "Price lists"]);
        expect(within(masterdata).getAllByText("1 new · 1 unchanged")).toHaveLength(2);
        expect(textsOutsideTree(safety).slice(0, 3)).toEqual(["Safety net 1.4.0", "· Needed by Invoicing", "Billing"]);
    });

    it("shows no document of the reviewed package", () => {
        renderAlso(depotReviewFor([INVOICING]));

        expect(screen.queryByText("Shipment")).toBeNull();
        expect(screen.queryByText("Ledger number")).toBeNull();
        expect(screen.queryByText(DEPOT)).toBeNull();
    });

    it("shows nothing without other apps", () => {
        const { container } = renderAlso(depotReviewFor(undefined));
        expect(container.textContent).toBe("");

        const empty = renderAlso(reviewOf({ alsoActivates: [] }));
        expect(empty.container.textContent).toBe("");
    });
});
