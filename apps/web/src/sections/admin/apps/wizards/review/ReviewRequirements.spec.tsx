import type { IAppReviewData } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "../../../../../../test/util/test-utils";
import {
    BILLING, DEPOT, HELD_LINE, INVOICING, LEDGER, MASTERDATA, MASTERDATA_CATALOG, SAFETY, SAFETY_APP_ID, SAFETY_CUSTOMS,
    coActivationOf, featureOf, requirementOf, reviewOf,
} from "../../../../../../test/util/appReviewFixtures";
import ReviewRequirements from "./ReviewRequirements";

/**
 * @file Spec of the requirements of the review: per core of the package that declares `requires`,
 * the name of its bundle and one line per entry, "Needs <unit> · <how this instance meets it>". A
 * refused entry shows the server's problem as it is, in warning colour. A unit or an app the
 * answer does not name shows its hid. Without requirements the section is not there.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const DEPOT_BUNDLE = { _hid: DEPOT, type: "bundle", name: "depot", label: "Depot" };

/** A Depot core that needs one unit in each state, with the names the answer gives them. */
const EVERY_STATE: IAppReviewData = reviewOf({
    configurations: [DEPOT_BUNDLE],
    features: [featureOf({ hid: INVOICING, bundle: DEPOT, name: "invoicing", label: "Invoicing" })],
    requirements: [{
        bundle: DEPOT,
        requires: [
            requirementOf({ bundle: DEPOT, feature: LEDGER, label: "Ledger", state: "delivered" }),
            // No label of its own: the name comes from the feature in the answer.
            requirementOf({ bundle: DEPOT, feature: INVOICING, state: "activatesAlso" }),
            requirementOf({ bundle: MASTERDATA, label: "Masterdata", state: "installed" }),
            requirementOf({ bundle: SAFETY, feature: BILLING, label: "Billing", state: "coActivated", app: SAFETY_APP_ID }),
            requirementOf({ bundle: SAFETY, feature: SAFETY_CUSTOMS, label: "Customs", state: "otherApp" }),
            requirementOf({ bundle: MASTERDATA, feature: MASTERDATA_CATALOG, label: "Catalog", state: "refused", problem: HELD_LINE }),
        ],
    }],
    alsoActivates: [coActivationOf({ app: SAFETY_APP_ID, label: "Safety net", version: "1.4.0" })],
});

/** The lines of EVERY_STATE, in the order of its entries. */
const EVERY_STATE_LINES = [
    "Needs Ledger · comes with this run",
    "Needs Invoicing · switched on with it",
    "Needs Masterdata · installed",
    "Needs Billing · switched on in Safety net",
    "Needs Customs · from another installed app",
    `Needs Catalog · ${HELD_LINE}`,
];

const renderRequirements = (review: IAppReviewData) => render(<ReviewRequirements review={review} />);

/** Whether `first` comes before `second` in the document. */
const comesBefore = (first: HTMLElement, second: HTMLElement): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("ReviewRequirements", () => {
    it("names the core by its bundle and words each state of its requirements in their order", () => {
        renderRequirements(EVERY_STATE);

        expect(screen.getByText("Requirements")).toBeTruthy();
        expect(screen.getByText("Depot")).toBeTruthy();
        const lines = EVERY_STATE_LINES.map((line) => screen.getByText(line));
        lines.slice(1).forEach((line, index) => expect(comesBefore(lines[index], line)).toBe(true));
    });

    it("shows a refused problem as the server words it, in warning colour, and the other lines muted", () => {
        renderRequirements(EVERY_STATE);

        expect(screen.getByText(`Needs Catalog · ${HELD_LINE}`).getAttribute("data-color")).toBe("warning");
        for (const line of EVERY_STATE_LINES.slice(0, -1)) {
            expect(screen.getByText(line).getAttribute("data-color")).toBe("muted");
        }
    });

    it("shows the hid of a core and of an app the answer does not name, and keeps the order of the cores", () => {
        renderRequirements(reviewOf({
            configurations: [DEPOT_BUNDLE],
            requirements: [
                { bundle: MASTERDATA, requires: [requirementOf({ bundle: SAFETY, feature: BILLING, label: "Billing", state: "coActivated", app: SAFETY_APP_ID })] },
                { bundle: DEPOT, requires: [requirementOf({ bundle: SAFETY, label: "Safety net" })] },
            ],
        }));

        expect(screen.getByText(`Needs Billing · switched on in ${SAFETY_APP_ID}`)).toBeTruthy();
        expect(comesBefore(screen.getByText(MASTERDATA), screen.getByText("Depot"))).toBe(true);
        expect(screen.getByText("Needs Safety net · installed")).toBeTruthy();
    });

    it("shows nothing without requirements", () => {
        const { container } = renderRequirements(reviewOf({ configurations: [DEPOT_BUNDLE] }));
        expect(container.textContent).toBe("");

        const empty = renderRequirements(reviewOf({ requirements: [] }));
        expect(empty.container.textContent).toBe("");
    });
});
