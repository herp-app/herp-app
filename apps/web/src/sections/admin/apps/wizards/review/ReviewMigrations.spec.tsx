import type { IAppMigration, IAppReviewFeature } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "../../../../../../test/util/test-utils";
import { ALREADY_F, DELETED_F, HELD_F, INSTALLED_F, UNKNOWN_F, depotReviewFor } from "../../../../../../test/util/appReviewFixtures";
import ReviewMigrations from "./ReviewMigrations";

/**
 * @file Spec of the migrations of the install review. A migration of the core shows its label and
 * its operations. Given the features of the review, a migration of a feature also names the
 * feature, and says why it runs when the feature is not simply installed: it is marked deleted, it
 * stays off, or the update takes it over. Without the features no migration names one.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const MARKED_DELETED_HINT = "Marked deleted, but its objects are still here: their migrations run, nothing else of it is delivered.";
const STAYS_OFF_HINT = "Stays off, but its objects are already here: their migrations run.";
const TAKEN_OVER_HINT = "Already there: this update takes it over and runs its migrations.";
const HINTS = [MARKED_DELETED_HINT, STAYS_OFF_HINT, TAKEN_OVER_HINT];

/** The features of Depot in every state a review shows. */
const DEPOT_FEATURES: ReadonlyArray<IAppReviewFeature> = depotReviewFor(undefined).features ?? [];

/** A feature of Depot by its hid, as the review answer gives it. */
const depotFeatureOf = (hid: string): IAppReviewFeature | undefined => DEPOT_FEATURES.find((feature) => feature.hid === hid);

/** A migration of Depot with one operation, of the core or of the given feature. */
const migrationOf = (label: string, feature?: string): IAppMigration => ({
    bundle: "depot",
    version: "1.1.0",
    label,
    operations: [{ action: "addField", params: { entity: "shipment", name: "ledgerNo" } }],
    ...(feature ? { feature } : {}),
});

const renderMigrations = (migrations: Array<IAppMigration>, featureOf?: (hid: string) => IAppReviewFeature | undefined) => render(
    <ReviewMigrations migrations={migrations} featureOf={featureOf} />,
);

/** The node of the migration with this label. */
const nodeOf = (label: string): HTMLElement => screen.getByText(label).closest("li") as HTMLElement;

/** The texts in a node that name a feature: the label of a Depot feature, or a feature hid. */
const featuresIn = (node: HTMLElement): Array<string> => {
    const labels = DEPOT_FEATURES.map((feature) => feature.label).join("|");
    return within(node).queryAllByText(new RegExp(`^(${labels}|Feature\\..+)$`)).map((element) => element.textContent ?? "");
};

/** The hints a node shows. */
const hintsIn = (node: HTMLElement): Array<string> => HINTS.filter((hint) => within(node).queryByText(hint) !== null);

describe("ReviewMigrations", () => {
    it("shows a migration of the core with its label and operations, and names no feature also when it knows them", () => {
        renderMigrations([migrationOf("Add the ledger number")], depotFeatureOf);

        const node = nodeOf("Add the ledger number");
        expect(within(node).getByText("1")).toBeTruthy();
        expect(within(node).getByText("addField")).toBeTruthy();
        expect(within(node).getByText("shipment · ledgerNo")).toBeTruthy();
        expect(featuresIn(node)).toEqual([]);
        expect(hintsIn(node)).toEqual([]);
    });

    it("names the feature of a migration, and an installed feature needs no hint", () => {
        renderMigrations([migrationOf("Add the supplier number", INSTALLED_F)], depotFeatureOf);

        const node = nodeOf("Add the supplier number");
        expect(featuresIn(node)).toEqual(["Supplier data"]);
        expect(hintsIn(node)).toEqual([]);
        expect(within(node).getByText("1")).toBeTruthy();
    });

    it("says why the migration of a feature marked deleted runs", () => {
        renderMigrations([migrationOf("Move the archive date", DELETED_F)], depotFeatureOf);

        const node = nodeOf("Move the archive date");
        expect(featuresIn(node)).toEqual(["Archive"]);
        expect(hintsIn(node)).toEqual([MARKED_DELETED_HINT]);
    });

    it("says why the migration of a feature that stays off runs", () => {
        renderMigrations([migrationOf("Rename the note text", HELD_F)], depotFeatureOf);

        const node = nodeOf("Rename the note text");
        expect(featuresIn(node)).toEqual(["Notes"]);
        expect(hintsIn(node)).toEqual([STAYS_OFF_HINT]);
    });

    it("says that the update takes over a feature that is already there and runs its migrations", () => {
        renderMigrations([migrationOf("Add the return reason", ALREADY_F)], depotFeatureOf);

        const node = nodeOf("Add the return reason");
        expect(featuresIn(node)).toEqual(["Returns"]);
        expect(hintsIn(node)).toEqual([TAKEN_OVER_HINT]);
    });

    it("names a feature the review does not know by its hid, without a hint", () => {
        renderMigrations([migrationOf("Add the unknown field", UNKNOWN_F)], depotFeatureOf);

        const node = nodeOf("Add the unknown field");
        expect(featuresIn(node)).toEqual([UNKNOWN_F]);
        expect(hintsIn(node)).toEqual([]);
    });

    it("names no feature and gives no hint without the features of the review", () => {
        renderMigrations([migrationOf("Move the archive date", DELETED_F), migrationOf("Add the return reason", ALREADY_F)]);

        for (const label of ["Move the archive date", "Add the return reason"]) {
            const node = nodeOf(label);
            expect(featuresIn(node)).toEqual([]);
            expect(hintsIn(node)).toEqual([]);
            expect(within(node).getByText("addField")).toBeTruthy();
        }
    });
});
