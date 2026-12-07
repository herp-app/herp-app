import { describe, expect, it } from "vitest";
import {
    BILLING, DEPOT, DEPOT_APP_ID, INVOICING, LEDGER, MASTERDATA, MASTERDATA_CATALOG, SAFETY, SAFETY_APP_ID, SAFETY_CUSTOMS, UNKNOWN_F, depotReviewFor, requirementOf,
} from "../../../../../test/util/appReviewFixtures";
import { activationResultOf, appLabelOf, neededByOf, requirementLabelOf, unitLabelOf } from "./appReviewLabels";

/**
 * @file Spec of the names of units, requirements and apps in a review, read from the answer itself:
 * a feature of the package by its label, a feature of another app with that app's label, the core
 * of a bundle by its bundle yml, else the label of a `requires` entry, else the hid. The line of the
 * units that need a feature and the result of an activation are named the same way.
 */

describe("unitLabelOf", () => {
    const review = depotReviewFor([INVOICING]);

    it("names a feature of the package by its label", () => {
        expect(unitLabelOf(review, LEDGER)).toBe("Ledger");
        expect(unitLabelOf(review, INVOICING)).toBe("Invoicing");
    });

    it("names a feature another app switches on with that app's label", () => {
        expect(unitLabelOf(review, BILLING)).toBe("Safety net › Billing");
    });

    it("names the core of a bundle by its bundle yml, own and co-activated", () => {
        expect(unitLabelOf(review, DEPOT)).toBe("Depot");
        expect(unitLabelOf(review, SAFETY)).toBe("Safety net");
        const nameOnly = { ...review, configurations: [{ _hid: DEPOT, type: "bundle", name: "depot" }] };
        expect(unitLabelOf(nameOnly, DEPOT)).toBe("depot");
    });

    it("names a unit only a requires entry knows by the entry's label", () => {
        expect(unitLabelOf(review, MASTERDATA)).toBe("Masterdata");
        expect(unitLabelOf(review, MASTERDATA_CATALOG)).toBe("Catalog");
        // Customs of Safety net is named by the entry of Customs desk only.
        expect(unitLabelOf(review, SAFETY_CUSTOMS)).toBe("Customs");
    });

    it("falls back to the hid", () => {
        expect(unitLabelOf(review, UNKNOWN_F)).toBe(UNKNOWN_F);
        expect(unitLabelOf(undefined, LEDGER)).toBe(LEDGER);
    });
});

describe("neededByOf", () => {
    it("says which units need a feature, each named like unitLabelOf, with the translated lead", () => {
        const t = (text: string): string => `<${text}>`;
        expect(neededByOf(depotReviewFor([INVOICING]), [INVOICING, BILLING, UNKNOWN_F], t)).toBe(`<Needed by> Invoicing, Safety net › Billing, ${UNKNOWN_F}`);
    });
});

describe("requirementLabelOf and appLabelOf", () => {
    const review = depotReviewFor([INVOICING]);

    it("takes the label of the entry, else the label found in the answer, else the hid", () => {
        expect(requirementLabelOf(review, requirementOf({ bundle: SAFETY, feature: BILLING, label: "Billing" }))).toBe("Billing");
        expect(requirementLabelOf(review, requirementOf({ bundle: DEPOT, feature: LEDGER }))).toBe("Ledger");
        expect(requirementLabelOf(review, requirementOf({ bundle: SAFETY }))).toBe("Safety net");
        expect(requirementLabelOf(review, requirementOf({ bundle: DEPOT, feature: UNKNOWN_F }))).toBe(UNKNOWN_F);
    });

    it("names another app by its label in the answer, else by its hid", () => {
        expect(appLabelOf(review, SAFETY_APP_ID)).toBe("Safety net");
        expect(appLabelOf(review, DEPOT_APP_ID)).toBe(DEPOT_APP_ID);
    });
});

describe("activationResultOf", () => {
    it("names what was switched on, per other app by that app's label", () => {
        const review = depotReviewFor([INVOICING]);

        expect(activationResultOf({ activated: [INVOICING, LEDGER], alsoActivated: [{ app: SAFETY_APP_ID, features: [BILLING] }] }, review)).toEqual({
            activated: ["Invoicing", "Ledger"],
            alsoActivated: [{ app: "Safety net", features: ["Billing"] }],
        });
    });

    it("keeps a hid it cannot name, and an answer without other apps has none", () => {
        const review = depotReviewFor([INVOICING]);

        expect(activationResultOf({ activated: [UNKNOWN_F] }, review)).toEqual({ activated: [UNKNOWN_F], alsoActivated: [] });
        expect(activationResultOf({ activated: [INVOICING], alsoActivated: [{ app: DEPOT_APP_ID, features: [UNKNOWN_F] }] }, review)).toEqual({
            activated: ["Invoicing"],
            alsoActivated: [{ app: DEPOT_APP_ID, features: [UNKNOWN_F] }],
        });
        expect(activationResultOf({ activated: [LEDGER] }, undefined)).toEqual({ activated: [LEDGER], alsoActivated: [] });
    });
});
