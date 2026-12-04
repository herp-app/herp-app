import type { IAppReviewFeature, IField } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    ALREADY_F, DELETED_F, DEPOT, HELD_F, INSTALLED_F, INVOICING, LEDGER, TRACKING, CUSTOMS, depotReviewFor, featureOf,
} from "../../../../../test/util/appReviewFixtures";
import { APP_FORM_BUNDLE } from "./appFormBundle";
import {
    activationChoiceOf, chosenFromForm, featureChipOf, featureChoiceSchema, featureChoiceValues, featureKeyOf, featureRowsOf, installBodyOf, reviewQueryKey,
    sameChoice, updateBodyOf, type FeatureLook,
} from "./appFeatures";

/**
 * @file Spec of the pure helpers of the feature choice: the query key of a review per choice, the
 * rows of the Features section with their look, lock and checkbox, the state chip of a row, the
 * form schema and values built from them, the choice read back from the form, the comparison of two
 * choices, what an activation posts, and the bodies of the install and the update POST.
 */

const PATH = "/apps/install/App.6b109c26c57c6b15479b9d3b";

describe("reviewQueryKey", () => {
    it("keys no choice by the path alone, the empty choice by 'features=', a choice by its sorted unique hids", () => {
        expect(reviewQueryKey(PATH)).toEqual([PATH]);
        expect(reviewQueryKey(PATH, undefined)).toEqual([PATH]);
        expect(reviewQueryKey(PATH, [])).toEqual([PATH, "features="]);
        expect(reviewQueryKey(PATH, [LEDGER, INVOICING, INVOICING])).toEqual([PATH, `features=${INVOICING}`, `features=${LEDGER}`]);
    });

    it("gives two orders of one set one key, and encodes each hid", () => {
        expect(reviewQueryKey(PATH, [INVOICING, TRACKING])).toEqual(reviewQueryKey(PATH, [TRACKING, INVOICING]));
        // Hids need no encoding, but a text that does is encoded.
        expect(reviewQueryKey(PATH, ["a&b"])).toEqual([PATH, "features=a%26b"]);
    });
});

describe("featureRowsOf", () => {
    const rowsOf = (chosen?: ReadonlyArray<string>) => Object.fromEntries(featureRowsOf(depotReviewFor([INVOICING]).features ?? [], chosen)
        .map((row) => [row.name, `${row.look} ${row.locked ? "locked" : "free"} ${row.on ? "on" : "off"}`]));

    it("maps each state to its look, lock and checkbox, in package order", () => {
        expect(rowsOf([INVOICING])).toEqual({
            invoicing: "switchable free on",
            ledger: "needed locked on",
            customsDesk: "switchable free off",
            tracking: "switchable free off",
            supplierData: "installed locked on",
            returns: "alreadyThere locked on",
            notes: "staysOff locked off",
            archive: "markedDeleted locked off",
        });
        expect(featureRowsOf(depotReviewFor(undefined).features ?? []).map((row) => row.hid))
            .toEqual([INVOICING, LEDGER, CUSTOMS, TRACKING, INSTALLED_F, ALREADY_F, HELD_F, DELETED_F]);
    });

    it("lets a switchable row follow the choice, else what the answer selects", () => {
        const noChoice = featureRowsOf(depotReviewFor(undefined).features ?? []);
        expect(noChoice.find((row) => row.hid === TRACKING)?.on).toBe(true);
        expect(noChoice.find((row) => row.hid === INVOICING)?.on).toBe(false);

        // The answer on screen still selects Tracking, but the operator switched it off.
        const switchedOff = featureRowsOf(depotReviewFor(undefined).features ?? [], [CUSTOMS]);
        expect(switchedOff.find((row) => row.hid === TRACKING)?.on).toBe(false);
        expect(switchedOff.find((row) => row.hid === CUSTOMS)?.on).toBe(true);
        // A locked row shows what the answer selects, whatever the choice says.
        expect(featureRowsOf(depotReviewFor(undefined).features ?? [], [INSTALLED_F]).find((row) => row.hid === INSTALLED_F)?.on).toBe(true);
    });

    it("carries the label, name, description, requires and needed-by hids of a row", () => {
        const ledger = featureRowsOf(depotReviewFor([INVOICING]).features ?? [], [INVOICING]).find((row) => row.hid === LEDGER);
        const supplier = featureRowsOf(depotReviewFor(undefined).features ?? []).find((row) => row.hid === INSTALLED_F);

        expect(ledger).toMatchObject({ key: featureKeyOf(LEDGER), label: "Ledger", name: "ledger", requiredBy: [INVOICING], requires: [] });
        expect(supplier).toMatchObject({ description: "Supplier specific order data", requiredBy: [] });
        expect(supplier?.requires).toHaveLength(1);
    });
});

describe("featureChipOf", () => {
    it("gives a locked row the translated chip of its state, and a switchable row none", () => {
        const t = (text: string): string => `<${text}>`;
        const looks: Array<FeatureLook> = ["installed", "alreadyThere", "needed", "staysOff", "markedDeleted", "switchable"];
        expect(looks.map((look) => featureChipOf(look, t))).toEqual([
            { label: "<Installed>", color: "success" },
            { label: "<Already there>", color: "info" },
            { label: "<Needed>", color: "info" },
            { label: "<Stays off>", color: "warning" },
            { label: "<Marked deleted>", color: "default" },
            undefined,
        ]);
    });
});

describe("the form of the choice", () => {
    it("featureKeyOf keeps no '.' and differs per hid", () => {
        expect(featureKeyOf(INVOICING)).toBe("6b109c2616c0480730e3db33");
        expect(featureKeyOf(INVOICING)).not.toContain(".");
        expect(featureKeyOf(INVOICING)).not.toBe(featureKeyOf(LEDGER));
    });

    it("builds one optional checkbox per row, disables exactly the locked rows and keeps its field hids when rebuilt", () => {
        const rows = featureRowsOf(depotReviewFor([INVOICING]).features ?? [], [INVOICING]);
        const schema = featureChoiceSchema(rows);
        const fields: Array<IField> = Object.values(schema);

        expect(Object.keys(schema)).toEqual(rows.map((row) => row.key));
        expect(fields.every((field) => field.fieldType === "boolean" && field.optional === true && field.bundle === APP_FORM_BUNDLE)).toBe(true);
        expect(schema[featureKeyOf(INVOICING)]).toMatchObject({ name: featureKeyOf(INVOICING), label: "Invoicing", description: "Invoices for shipments" });
        expect(Object.keys(schema).filter((key) => schema[key]?.options?.disabled === true))
            .toEqual(rows.filter((row) => row.locked).map((row) => row.key));

        const rebuilt = featureChoiceSchema(featureRowsOf(depotReviewFor(undefined).features ?? []));
        expect(Object.keys(rebuilt).map((key) => rebuilt[key]?._hid)).toEqual(Object.keys(schema).map((key) => schema[key]?._hid));
        expect(new Set(fields.map((field) => field._hid)).size).toBe(rows.length);
    });

    it("seeds each checkbox with its row", () => {
        const rows = featureRowsOf(depotReviewFor(undefined).features ?? []);
        expect(featureChoiceValues(rows)).toEqual({ _hid: "", ...Object.fromEntries(rows.map((row) => [row.key, row.on])) });
    });

    it("chosenFromForm drops a locked row reported true and keeps a switchable one, sorted", () => {
        const rows = featureRowsOf(depotReviewFor([INVOICING]).features ?? [], [INVOICING]);
        const submitted = Object.fromEntries(rows.map((row) => [row.key, true]));
        submitted[featureKeyOf(CUSTOMS)] = false;

        expect(chosenFromForm(rows, submitted)).toEqual([INVOICING, TRACKING].sort());
        expect(chosenFromForm(rows, {})).toEqual([]);
    });

    it("sameChoice ignores order and tells undefined from []", () => {
        expect(sameChoice([INVOICING, TRACKING], [TRACKING, INVOICING])).toBe(true);
        expect(sameChoice(undefined, undefined)).toBe(true);
        expect(sameChoice([], [])).toBe(true);
        expect(sameChoice(undefined, [])).toBe(false);
        expect(sameChoice([], undefined)).toBe(false);
        expect(sameChoice([INVOICING], [INVOICING, TRACKING])).toBe(false);
    });
});

describe("activationChoiceOf", () => {
    const features = depotReviewFor([INVOICING]).features ?? [];

    it("posts the chosen features when there are any", () => {
        expect(activationChoiceOf(features, [TRACKING, INVOICING])).toEqual([INVOICING, TRACKING].sort());
    });

    it("falls back to the selected features that are already there, never installed, needed or marked deleted ones", () => {
        expect(activationChoiceOf(features, undefined)).toEqual([ALREADY_F]);
        expect(activationChoiceOf(features, [])).toEqual([ALREADY_F]);
        expect(activationChoiceOf([featureOf({ hid: LEDGER, bundle: DEPOT, name: "ledger", label: "Ledger", selected: true, requiredBy: [INVOICING] })], undefined)).toEqual([]);
    });

    it("posts only the chosen features the answer still shows off, and else falls back to the features that are already there", () => {
        // A run that stopped partway left Invoicing and Ledger installed.
        const installed: Array<IAppReviewFeature> = features.map((feature) => (
            feature.hid === INVOICING || feature.hid === LEDGER ? { ...feature, state: "installed", requiredBy: [] } : feature
        ));
        expect(activationChoiceOf(installed, [INVOICING])).toEqual([ALREADY_F]);
        expect(activationChoiceOf(installed, [INVOICING, TRACKING])).toEqual([TRACKING]);
        expect(activationChoiceOf(features, [HELD_F, INSTALLED_F, DELETED_F, INVOICING])).toEqual([INVOICING]);
    });
});

describe("the bodies of the runs", () => {
    it("installBodyOf keeps the rules of a package without features", () => {
        expect(installBodyOf({ grantUserRole: true })).toBeUndefined();
        expect(installBodyOf({ grantUserRole: false })).toEqual({ userRolePermissions: false });
        expect(installBodyOf({ sidecars: { samba: true }, grantUserRole: true })).toEqual({ sidecars: { samba: true } });
        expect(installBodyOf({ sidecars: { samba: false }, grantUserRole: false })).toEqual({ sidecars: { samba: false }, userRolePermissions: false });
    });

    it("installBodyOf adds a choice, keeps an empty one and never sends null", () => {
        expect(installBodyOf({ grantUserRole: true, features: [] })).toEqual({ features: [] });
        expect(installBodyOf({ grantUserRole: false, features: [INVOICING] })).toEqual({ userRolePermissions: false, features: [INVOICING] });
        expect(installBodyOf({ grantUserRole: true, features: undefined })).toBeUndefined();
        expect(JSON.stringify(installBodyOf({ grantUserRole: false, features: undefined }))).not.toContain("null");
    });

    it("updateBodyOf sends a choice only when it names a feature", () => {
        expect(updateBodyOf(undefined)).toBeUndefined();
        expect(updateBodyOf([])).toBeUndefined();
        expect(updateBodyOf([INVOICING])).toEqual({ features: [INVOICING] });
    });
});
