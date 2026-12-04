import type { IAppCoActivation, IAppReviewData, IAppReviewFeature, IAppReviewRequirement, IConfigChange } from "herp-types";

/**
 * @file Review fixtures shared by the specs of the app wizards and the app page: builders for a
 * review answer, a feature, a requirement and the features another app switches on, the refusal
 * texts of the api, and the fixed Depot scenario. Depot is an app whose package has a feature in
 * every state a review shows, one that needs a feature of another installed app (Billing of
 * Safety net) and a core that requires another bundle. Its answers are a small fixed table, one per
 * choice: they hold what the api answers, no logic. The hids come from `herp-cli hid`.
 */

/** One document of the configuration a review lists. */
export type ReviewConfiguration = NonNullable<IAppReviewData["configurations"]>[number];

/** A review answer: the defaults of an empty package, with the given parts. */
export function reviewOf(parts: Partial<IAppReviewData> = {}): IAppReviewData {
    return { configurations: [], migrations: [], permissions: [], ...parts };
}

/** A feature as a review shows it: off, not selected, not on by default and without requires, unless given. */
export function featureOf(parts: Pick<IAppReviewFeature, "hid" | "bundle" | "name" | "label"> & Partial<IAppReviewFeature>): IAppReviewFeature {
    return { enabledByDefault: false, requires: [], state: "off", selected: false, ...parts };
}

/** A resolved `requires` entry: installed, unless given. */
export function requirementOf(parts: Pick<IAppReviewRequirement, "bundle"> & Partial<IAppReviewRequirement>): IAppReviewRequirement {
    return { state: "installed", ...parts };
}

/** The feature that delivers a document: the one it names, or the feature itself for its feature yml. */
function deliveringFeatureOf(document: ReviewConfiguration): string | undefined {
    const feature: unknown = document.feature;
    if (typeof feature === "string") {
        return feature;
    }
    return document.type === "feature" ? String(document._hid) : undefined;
}

/** The parts of a change a fixture may set: its hid always comes from its document. */
export type ChangePart = Partial<Omit<IConfigChange, "hid">>;

/**
 * The changes of a list of documents, as the api answers them: `changes[i]` names the hid of
 * `configurations[i]`, is a `create` and names the feature that delivers the document. The part at
 * the same position sets another kind, a dock or another feature.
 */
export function changesFor(configurations: ReadonlyArray<ReviewConfiguration>, parts: ReadonlyArray<ChangePart> = []): Array<IConfigChange> {
    return configurations.map((document, index) => {
        const feature = deliveringFeatureOf(document);
        return {
            kind: "create",
            ...(feature ? { feature } : {}),
            ...parts[index],
            hid: String(document._hid),
        };
    });
}

/**
 * What a run switches on in another app. The changes are paired with the documents by position:
 * `changes[i].hid` is the hid of `configurations[i]`, and `changes` only adds or overrides the
 * other parts of each change.
 */
export function coActivationOf(parts: Pick<IAppCoActivation, "app" | "label">
    & Partial<Omit<IAppCoActivation, "changes">>
    & { changes?: ReadonlyArray<ChangePart> }): IAppCoActivation {
    const configurations = parts.configurations ?? [];
    return {
        version: "1.0.0",
        neededBy: [],
        features: [],
        ...parts,
        configurations,
        changes: changesFor(configurations, parts.changes),
    };
}

/** The message of a refused delivery plan, exactly as the api words it (deliveryPlan.ts). */
export function deliveryRefusal(lines: ReadonlyArray<string>): string {
    return `The app cannot be delivered as asked:\n- ${lines.join("\n- ")}`;
}

/** The line of an app another run holds, exactly as the api words it (deliveryPlan.ts `busyLine`). */
export function busyLine(label: string): string {
    return `${JSON.stringify(label)} is busy: another run of it is in flight — try again when it is done`;
}

/** One answer of a review for one choice: the review, or the message of a refusal. */
export interface IReviewAnswer {
    /** The choice the review is asked with: undefined for no choice, [] for the empty choice. */
    choice: ReadonlyArray<string> | undefined;
    review?: IAppReviewData;
    refusal?: string;
}

/** Whether two choices are the same: undefined only matches undefined, lists match as sets. */
function choiceMatches(a: ReadonlyArray<string> | undefined, b: ReadonlyArray<string> | undefined): boolean {
    if (a === undefined || b === undefined) {
        return a === b;
    }
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every((hid) => right.has(hid));
}

/** The answer of a table for a choice, in any order of its hids; undefined when the table has none. */
export function answerFor(answers: ReadonlyArray<IReviewAnswer>, choice: ReadonlyArray<string> | undefined): IReviewAnswer | undefined {
    return answers.find((answer) => choiceMatches(answer.choice, choice));
}

// The bundles: Depot, the other app's Safety net, and Masterdata, which the Depot core requires.
export const DEPOT = "Bundle.6b109c255a8bff20bfacf46a";
export const SAFETY = "Bundle.6b109c26929e9bef8be31eae";
export const MASTERDATA = "Bundle.6b109c26775305decd00762e";

// The apps that deliver Depot and Safety net.
export const DEPOT_APP_ID = "App.6b109c26c57c6b15479b9d3b";
export const SAFETY_APP_ID = "App.6b109c26c7d444eeeb952830";

// The features of Depot, one per state a review shows.
/** Off. Needs Billing of Safety net and Ledger. */
export const INVOICING = "Feature.6b109c2616c0480730e3db33";
/** Off. Needed by Invoicing when that is chosen. */
export const LEDGER = "Feature.6b109c27c43ba371c77a7b4e";
/** Off. Chosen, it is refused: Safety net does not deliver Customs. */
export const CUSTOMS = "Feature.6b109c27b760b3de44497f47";
/** Off and on by default. */
export const TRACKING = "Feature.6b109c2772ed1f739ae1785b";
/** Installed. */
export const INSTALLED_F = "Feature.6b109c271cb2ee18f740789d";
/** Already there and selected: its objects lie on the instance, and the run takes it over. */
export const ALREADY_F = "Feature.6b109c2749bb650b4d186e50";
/** Already there, held back: one of its requires entries is refused. */
export const HELD_F = "Feature.6b109c2827003a68d34e503a";
/** Its feature yml is marked deleted. */
export const DELETED_F = "Feature.6b109c2885dd24bbae678370";

/** The feature of Safety net that Invoicing needs. */
export const BILLING = "Feature.6b109c28de079d55d87e99f0";
/** The feature of Safety net that Customs desk needs. The package of Safety net does not deliver it. */
export const SAFETY_CUSTOMS = "Feature.6b109d4db32ca1adf7f57714";
/** A feature of Masterdata that no installed app delivers. Held back needs it. */
export const MASTERDATA_CATALOG = "Feature.6b109c289908bc41f269c87f";
/** A feature hid that no Depot answer names. */
export const UNKNOWN_F = "Feature.6b109db613f51361ab994895";

// Documents of the packages.
/** The entity of the Depot core. Ledger docks a field into it. */
export const SHIPMENT = "Entity.6b109c28093c4f4d89dc3a89";
/** The menu of Invoicing. */
export const INVOICING_MENU = "Menu.6b109c29e456f76f1945e9a5";
/** The field of Ledger. */
export const LEDGER_NO = "Field__string.6b109c29f1ce2767c0d4b38b";
/** The field of Billing, in Safety net. */
export const INVOICE_NO = "Field__string.6b109c29feb477b730a65893";

/** The line that refuses the choice of Customs desk. */
export const CUSTOMS_LINE = "feature \"customsDesk\" needs feature \"Customs\" of app \"Safety net\", which version 1.4.0 of \"Safety net\" does not deliver — update \"Safety net\" first";

/** The line that holds back the feature that is already there. */
export const HELD_LINE = "feature \"notes\" needs feature \"Catalog\" of \"masterdata\", which is not installed, and no installed app delivers bundle \"masterdata\" — "
    + "there is no package to switch it on from — install \"Masterdata\" first";

const NEEDS_MASTERDATA = { bundle: MASTERDATA, label: "Masterdata" };
const NEEDS_BILLING = { bundle: SAFETY, feature: BILLING, label: "Billing" };
const NEEDS_LEDGER = { bundle: DEPOT, feature: LEDGER, label: "Ledger" };

/** The features of Depot in package order, as a review that chooses nothing of them shows them. */
const DEPOT_FEATURES: ReadonlyArray<IAppReviewFeature> = [
    featureOf({
        hid: INVOICING, bundle: DEPOT, name: "invoicing", label: "Invoicing", description: "Invoices for shipments",
        requires: [requirementOf({ ...NEEDS_BILLING, state: "otherApp" }), requirementOf({ ...NEEDS_LEDGER, state: "activatesAlso" })],
    }),
    featureOf({ hid: LEDGER, bundle: DEPOT, name: "ledger", label: "Ledger" }),
    featureOf({
        hid: CUSTOMS, bundle: DEPOT, name: "customsDesk", label: "Customs desk",
        requires: [requirementOf({ bundle: SAFETY, feature: SAFETY_CUSTOMS, label: "Customs", state: "otherApp" })],
    }),
    featureOf({ hid: TRACKING, bundle: DEPOT, name: "tracking", label: "Tracking", enabledByDefault: true }),
    featureOf({
        hid: INSTALLED_F, bundle: DEPOT, name: "supplierData", label: "Supplier data", description: "Supplier specific order data",
        state: "installed", selected: true, requires: [requirementOf(NEEDS_MASTERDATA)],
    }),
    featureOf({ hid: ALREADY_F, bundle: DEPOT, name: "returns", label: "Returns", state: "alreadyThere", selected: true }),
    featureOf({
        hid: HELD_F, bundle: DEPOT, name: "notes", label: "Notes", state: "alreadyThere",
        requires: [requirementOf({ bundle: MASTERDATA, feature: MASTERDATA_CATALOG, label: "Catalog", state: "refused", problem: HELD_LINE })],
    }),
    featureOf({ hid: DELETED_F, bundle: DEPOT, name: "archive", label: "Archive", state: "markedDeleted" }),
];

/** The features of Depot with the parts a choice changes, by hid. */
function depotFeatures(changed: Readonly<Record<string, Partial<IAppReviewFeature>>>): Array<IAppReviewFeature> {
    return DEPOT_FEATURES.map((feature) => ({ ...feature, ...changed[feature.hid] }));
}

/** The feature yml of a feature of Depot, as the package ships it: it names no feature, it is one. */
function featureYml(hid: string): ReviewConfiguration {
    const feature = DEPOT_FEATURES.find((candidate) => candidate.hid === hid);
    return { _hid: hid, type: "feature", bundle: DEPOT, name: feature?.name, label: feature?.label };
}

/** The documents of the Depot core: its bundle yml and its entity. */
const CORE_DOCUMENTS: ReadonlyArray<ReviewConfiguration> = [
    { _hid: DEPOT, type: "bundle", name: "depot", label: "Depot", requires: [NEEDS_MASTERDATA] },
    { _hid: SHIPMENT, type: "entity", bundle: DEPOT, name: "shipment", label: "Shipment", fields: {} },
];

/** The documents of Invoicing and of Ledger, which comes with it. Ledger docks its field into the core entity. */
const INVOICING_DOCUMENTS: ReadonlyArray<ReviewConfiguration> = [
    featureYml(INVOICING),
    { _hid: INVOICING_MENU, type: "menu", bundle: DEPOT, feature: INVOICING, name: "invoicing", label: "Invoicing" },
    featureYml(LEDGER),
    { _hid: LEDGER_NO, type: "field", bundle: DEPOT, feature: LEDGER, fieldType: "string", name: "ledgerNo", label: "Ledger number" },
    { _hid: SHIPMENT, type: "entity", bundle: DEPOT, feature: LEDGER, name: "shipment", fields: { ledgerNo: LEDGER_NO } },
];

/** The documents of the features that are on without a choice: installed and already there. */
const KEPT_DOCUMENTS: ReadonlyArray<ReviewConfiguration> = [
    featureYml(INSTALLED_F),
    featureYml(ALREADY_F),
];

/** The document of Tracking. */
const TRACKING_DOCUMENTS: ReadonlyArray<ReviewConfiguration> = [featureYml(TRACKING)];

/** A review of Depot with these documents. The kinds of change: the installed feature is unchanged, the shipment dock adds entries. */
function depotReview(documents: ReadonlyArray<ReadonlyArray<ReviewConfiguration>>, features: Array<IAppReviewFeature>, alsoActivates?: Array<IAppCoActivation>): IAppReviewData {
    const configurations = documents.flat();
    const parts = configurations.map((document): ChangePart => {
        if (deliveringFeatureOf(document) === INSTALLED_F) {
            return { kind: "unchanged" };
        }
        return document._hid === SHIPMENT && document.feature === LEDGER ? { kind: "update", dock: true } : {};
    });
    return reviewOf({
        configurations,
        changes: changesFor(configurations, parts),
        features,
        requirements: [{ bundle: DEPOT, requires: [requirementOf(NEEDS_MASTERDATA)] }],
        ...(alsoActivates ? { alsoActivates } : {}),
    });
}

/** Billing of Safety net, switched on with Invoicing. Its core is applied again unchanged. */
const SAFETY_BILLING = coActivationOf({
    app: SAFETY_APP_ID,
    label: "Safety net",
    version: "1.4.0",
    neededBy: [INVOICING],
    features: [featureOf({ hid: BILLING, bundle: SAFETY, name: "billing", label: "Billing", selected: true })],
    configurations: [
        { _hid: SAFETY, type: "bundle", name: "safety", label: "Safety net" },
        { _hid: BILLING, type: "feature", bundle: SAFETY, name: "billing", label: "Billing" },
        { _hid: INVOICE_NO, type: "field", bundle: SAFETY, feature: BILLING, fieldType: "string", name: "invoiceNo", label: "Invoice number" },
    ],
    changes: [{ kind: "unchanged" }],
});

/** Invoicing as a choice selects it: its own Ledger comes with it, Billing comes from Safety net. */
const INVOICING_CHOSEN: Readonly<Record<string, Partial<IAppReviewFeature>>> = {
    [INVOICING]: {
        selected: true,
        requires: [requirementOf({ ...NEEDS_BILLING, state: "coActivated", app: SAFETY_APP_ID }), requirementOf({ ...NEEDS_LEDGER, state: "activatesAlso" })],
    },
    [LEDGER]: { selected: true, requiredBy: [INVOICING] },
};

/**
 * The answers of the Depot reviews by choice: no choice (Tracking is on by default), the empty
 * choice, Invoicing with and without Tracking, and Customs desk, which is refused.
 */
export const depotAnswers: ReadonlyArray<IReviewAnswer> = [
    {
        choice: undefined,
        review: depotReview([CORE_DOCUMENTS, TRACKING_DOCUMENTS, KEPT_DOCUMENTS], depotFeatures({ [TRACKING]: { selected: true } })),
    },
    {
        choice: [],
        review: depotReview([CORE_DOCUMENTS, KEPT_DOCUMENTS], depotFeatures({})),
    },
    {
        choice: [INVOICING],
        review: depotReview([CORE_DOCUMENTS, INVOICING_DOCUMENTS, KEPT_DOCUMENTS], depotFeatures(INVOICING_CHOSEN), [SAFETY_BILLING]),
    },
    {
        choice: [INVOICING, TRACKING],
        review: depotReview(
            [CORE_DOCUMENTS, INVOICING_DOCUMENTS, TRACKING_DOCUMENTS, KEPT_DOCUMENTS],
            depotFeatures({ ...INVOICING_CHOSEN, [TRACKING]: { selected: true } }),
            [SAFETY_BILLING],
        ),
    },
    { choice: [CUSTOMS], refusal: deliveryRefusal([CUSTOMS_LINE]) },
];

/** The Depot review for a choice. It throws when the table holds no review for it. */
export function depotReviewFor(choice: ReadonlyArray<string> | undefined): IAppReviewData {
    const review = answerFor(depotAnswers, choice)?.review;
    if (!review) {
        throw new Error(`The Depot table has no review for the choice ${JSON.stringify(choice)}.`);
    }
    return review;
}
