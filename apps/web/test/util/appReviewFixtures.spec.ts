import { describe, expect, it } from "vitest";
import {
    ALREADY_F, BILLING, CUSTOMS, DELETED_F, DEPOT, HELD_F, INSTALLED_F, INVOICE_NO, INVOICING, LEDGER, MASTERDATA, SAFETY, SAFETY_APP_ID, TRACKING,
    answerFor, busyLine, coActivationOf, deliveryRefusal, depotAnswers, depotReviewFor, featureOf, requirementOf, reviewOf,
} from "./appReviewFixtures";

/**
 * @file Spec of the shared review fixtures: the builders keep their defaults, a co-activation pairs
 * each change with the document at its position, the Depot table answers each choice it knows
 * (no choice and the empty choice apart), and the refusal texts match the api.
 */

const SAFETY_BUNDLE_YML = { _hid: SAFETY, type: "bundle", name: "safety", label: "Safety net" };
const INVOICE_NO_YML = { _hid: INVOICE_NO, type: "field", bundle: SAFETY, feature: BILLING, fieldType: "string", name: "invoiceNo", label: "Invoice number" };

describe("review builders", () => {
    it("start a review with empty configurations, migrations and permissions", () => {
        expect(reviewOf()).toEqual({ configurations: [], migrations: [], permissions: [] });
        expect(reviewOf({ version: "1.1.0" }).version).toBe("1.1.0");
    });

    it("start a feature off, not selected, on by default false and without requires", () => {
        expect(featureOf({ hid: LEDGER, bundle: DEPOT, name: "ledger", label: "Ledger" })).toEqual({
            hid: LEDGER, bundle: DEPOT, name: "ledger", label: "Ledger", enabledByDefault: false, requires: [], state: "off", selected: false,
        });
    });

    it("start a requirement installed", () => {
        expect(requirementOf({ bundle: MASTERDATA, label: "Masterdata" })).toEqual({ bundle: MASTERDATA, label: "Masterdata", state: "installed" });
    });

    it("coActivationOf pairs each change with the document at its position", () => {
        const also = coActivationOf({
            app: SAFETY_APP_ID,
            label: "Safety net",
            configurations: [SAFETY_BUNDLE_YML, INVOICE_NO_YML],
            changes: [{ kind: "unchanged" }, {}],
        });

        expect(also.changes).toEqual([
            { hid: SAFETY, kind: "unchanged" },
            // A document of a feature names it, like the api's changes do.
            { hid: INVOICE_NO, kind: "create", feature: BILLING },
        ]);
        expect(also.changes.map((change) => change.hid)).toEqual(also.configurations.map((document) => document._hid));
        expect({ version: also.version, neededBy: also.neededBy, features: also.features }).toEqual({ version: "1.0.0", neededBy: [], features: [] });
    });
});

describe("the Depot scenario", () => {
    const stateOf = (choice: ReadonlyArray<string> | undefined) => Object.fromEntries((depotReviewFor(choice).features ?? [])
        .map((feature) => [feature.name, `${feature.state}${feature.selected ? ", selected" : ""}`]));

    it("lists every look in package order, the core requirement and a bundle yml per core", () => {
        const review = depotReviewFor(undefined);

        expect(review.features?.map((feature) => feature.hid)).toEqual([INVOICING, LEDGER, CUSTOMS, TRACKING, INSTALLED_F, ALREADY_F, HELD_F, DELETED_F]);
        expect(stateOf(undefined)).toEqual({
            invoicing: "off", ledger: "off", customsDesk: "off", tracking: "off, selected", supplierData: "installed, selected",
            returns: "alreadyThere, selected", notes: "alreadyThere", archive: "markedDeleted",
        });
        expect(review.features?.find((feature) => feature.hid === HELD_F)?.requires.map((entry) => entry.state)).toEqual(["refused"]);
        expect(review.requirements).toEqual([{ bundle: DEPOT, requires: [{ bundle: MASTERDATA, label: "Masterdata", state: "installed" }] }]);
        expect(review.configurations?.filter((document) => document.type === "bundle").map((document) => document._hid)).toEqual([DEPOT]);
        expect(review.alsoActivates).toBeUndefined();
    });

    it("tells no choice from the empty choice: only no choice switches on what is on by default", () => {
        expect(stateOf(undefined).tracking).toBe("off, selected");
        expect(stateOf([]).tracking).toBe("off");
    });

    it("answers [INVOICING] with LEDGER needed by it and Billing switched on in Safety net", () => {
        const review = depotReviewFor([INVOICING]);
        const ledger = review.features?.find((feature) => feature.hid === LEDGER);
        const invoicing = review.features?.find((feature) => feature.hid === INVOICING);

        expect(ledger).toMatchObject({ state: "off", selected: true, requiredBy: [INVOICING] });
        expect(invoicing?.requires).toEqual([
            { bundle: SAFETY, feature: BILLING, label: "Billing", state: "coActivated", app: SAFETY_APP_ID },
            { bundle: DEPOT, feature: LEDGER, label: "Ledger", state: "activatesAlso" },
        ]);
        expect(review.alsoActivates).toHaveLength(1);
        const [also] = review.alsoActivates ?? [];
        expect({ app: also?.app, label: also?.label, neededBy: also?.neededBy }).toEqual({ app: SAFETY_APP_ID, label: "Safety net", neededBy: [INVOICING] });
        expect(also?.features.map((feature) => [feature.hid, feature.selected])).toEqual([[BILLING, true]]);
        expect(also?.configurations.filter((document) => document.type === "bundle").map((document) => document._hid)).toEqual([SAFETY]);
        expect(also?.changes.map((change) => change.hid)).toEqual(also?.configurations.map((document) => document._hid));
    });

    it("finds an answer by its choice in any order, and refuses a choice it does not know", () => {
        expect(answerFor(depotAnswers, [TRACKING, INVOICING])).toBe(answerFor(depotAnswers, [INVOICING, TRACKING]));
        expect(answerFor(depotAnswers, [INVOICING, TRACKING])?.review?.features?.find((feature) => feature.hid === TRACKING)?.selected).toBe(true);
        expect(answerFor(depotAnswers, [CUSTOMS])?.refusal).toBe(deliveryRefusal([
            "feature \"customsDesk\" needs feature \"Customs\" of app \"Safety net\", which version 1.4.0 of \"Safety net\" does not deliver — update \"Safety net\" first",
        ]));
        expect(answerFor(depotAnswers, [LEDGER])).toBeUndefined();
        expect(() => depotReviewFor([LEDGER])).toThrow("no review");
    });
});

describe("refusal texts", () => {
    it("deliveryRefusal builds the exact text of the api", () => {
        expect(deliveryRefusal(["a line", "another line"])).toBe("The app cannot be delivered as asked:\n- a line\n- another line");
    });

    it("busyLine words the busy line of the api", () => {
        expect(busyLine("Safety net")).toBe("\"Safety net\" is busy: another run of it is in flight — try again when it is done");
    });
});
