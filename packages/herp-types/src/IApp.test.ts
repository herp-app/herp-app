import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
    AppRequirementState,
    IAppCoActivation,
    IAppFeatureActivation,
    IAppReviewCoreRequirements,
    IAppReviewData,
    IAppReviewFeature,
    IAppReviewRequirement,
} from "./IApp.js";

/**
 * @file The review contract of feature requirements, held at compile time: every entry of a
 * `requires` list answers how this instance meets it, always with a state, a feature names what
 * pulled it in, and a review names the cores' requirements and what it switches on in other apps.
 * Every key of it is optional on the review, so a package without features and without requires
 * answers without them.
 */

// The two bundles of real apps; the rest made with `herp-cli hid` for this file.
const ORDERS = "Bundle.6179165c20b32aa362bfba11";
const MASTERDATA = "Bundle.6124a4aa8788c5b5028d333b";
const BILLING = "Feature.6b0fc495935d0c3566fe77c9";
const LEDGER = "Feature.6b0fc4969a733890dd4e7ffe";
const DEPOT_APP = "App.6b0fc496aeea1bc0aee4d2b5";

const activatesAlso: IAppReviewRequirement = { bundle: ORDERS, feature: BILLING, label: "Billing", state: "activatesAlso" };
const coActivated: IAppReviewRequirement = { bundle: MASTERDATA, feature: LEDGER, state: "coActivated", app: DEPOT_APP };
const refused: IAppReviewRequirement = { bundle: MASTERDATA, state: "refused", problem: "the core of \"orders\" needs \"Masterdata\" (Bundle.6124a4aa8788c5b5028d333b), which this instance does not have — install \"Masterdata\" first" };
// @ts-expect-error A requirement state is one of the six states of the review.
const unknownState: IAppReviewRequirement = { bundle: MASTERDATA, state: "missing" };
// @ts-expect-error The review resolves every entry: it always says how this instance meets it.
const unresolved: IAppReviewRequirement = { bundle: MASTERDATA, label: "Masterdata" };

const states: Array<AppRequirementState> = ["delivered", "activatesAlso", "installed", "coActivated", "otherApp", "refused"];

const feature: IAppReviewFeature = {
    hid: LEDGER, bundle: ORDERS, name: "ledger", label: "Ledger", enabledByDefault: false,
    requires: [activatesAlso, coActivated], state: "off", selected: true, requiredBy: [BILLING],
};

const core: IAppReviewCoreRequirements = { bundle: ORDERS, requires: [refused] };

const alsoActivates: IAppCoActivation = {
    app: DEPOT_APP, label: "Depot", version: "1.2.0", neededBy: [BILLING],
    features: [feature], configurations: [{ _hid: LEDGER, type: "feature", bundle: MASTERDATA, name: "ledger" }],
    changes: [{ hid: LEDGER, kind: "create" }],
};

const review: IAppReviewData = { features: [feature], requirements: [core], alsoActivates: [alsoActivates] };
const activation: IAppFeatureActivation = { activated: [LEDGER], alsoActivated: [{ app: DEPOT_APP, features: [LEDGER] }] };

describe("the review of requirements", () => {
    it("adds no key to a review or an activation that does not need it", () => {
        const plain: IAppReviewData = { configurations: [] };
        const activated: IAppFeatureActivation = { activated: [] };

        assert.deepEqual(Object.keys(plain), ["configurations"]);
        assert.deepEqual(Object.keys(activated), ["activated"]);
        assert.equal(states.length, 6);
        assert.deepEqual([review.requirements?.length, review.alsoActivates?.length, activation.alsoActivated?.length], [1, 1, 1]);
        assert.equal(unknownState.bundle, MASTERDATA);
        assert.equal(unresolved.bundle, MASTERDATA);
    });
});
