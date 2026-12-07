import type { IAppFeatureActivation, IAppReviewData, IAppReviewRequirement, IRequirement } from "herp-types";
import { getHid } from "../../../../utils/helper";

/**
 * @file The names of the units, requirements and apps a review answer mentions by hid, read from
 * the answer itself. A unit is a feature (Feature hid) or the core of a bundle (Bundle hid). Its
 * name is found in this order: a feature of the package by its label, a feature another app
 * switches on as "<app label> › <label>", the core of a bundle by its bundle yml (label, else
 * name), the label of a `requires` entry that names the unit, else the hid. The line of the units
 * that need a feature and the result of an activation are named the same way.
 */

/** One document of a review's configuration. */
type ReviewDocument = NonNullable<IAppReviewData["configurations"]>[number];

/** The hid of the unit an entry names: its feature, else the core of its bundle. */
const unitOf = (entry: IRequirement): string => entry.feature ?? entry.bundle;

/** The label, else the name, of the bundle yml with this hid among the documents. */
function bundleLabelIn(documents: ReadonlyArray<ReviewDocument> | undefined, hid: string): string | undefined {
    const bundle = documents?.find((document) => document.type === "bundle" && getHid(document._hid) === hid);
    const label: unknown = bundle?.label;
    const name: unknown = bundle?.name;
    if (typeof label === "string" && label) {
        return label;
    }
    return typeof name === "string" && name ? name : undefined;
}

/** Every `requires` entry of the answer: of its features, its cores and the features of other apps. */
function entriesOf(review: IAppReviewData): Array<IAppReviewRequirement> {
    return [
        ...(review.features ?? []).flatMap((feature) => feature.requires),
        ...(review.requirements ?? []).flatMap((core) => core.requires),
        ...(review.alsoActivates ?? []).flatMap((also) => also.features.flatMap((feature) => feature.requires)),
    ];
}

/** The name of a unit in a review, or its hid when the answer does not name it. */
export function unitLabelOf(review: IAppReviewData | undefined, hid: string): string {
    if (!review) {
        return hid;
    }
    const own = review.features?.find((feature) => feature.hid === hid);
    if (own) {
        return own.label;
    }
    for (const also of review.alsoActivates ?? []) {
        const feature = also.features.find((candidate) => candidate.hid === hid);
        if (feature) {
            return `${also.label} › ${feature.label}`;
        }
    }
    const bundle = bundleLabelIn(review.configurations, hid)
        ?? (review.alsoActivates ?? []).map((also) => bundleLabelIn(also.configurations, hid)).find((label) => label !== undefined);
    if (bundle) {
        return bundle;
    }
    return entriesOf(review).find((entry) => unitOf(entry) === hid && entry.label)?.label ?? hid;
}

/** The line of the units that need a feature, "Needed by <names>", with the lead translated by `t`. */
export function neededByOf(review: IAppReviewData | undefined, hids: ReadonlyArray<string>, t: (text: string) => string): string {
    return `${t("Needed by")} ${hids.map((hid) => unitLabelOf(review, hid)).join(", ")}`;
}

/** The name of what a `requires` entry needs: its own label, else the name found in the answer, else the hid. */
export function requirementLabelOf(review: IAppReviewData | undefined, entry: IRequirement): string {
    return entry.label || unitLabelOf(review, unitOf(entry));
}

/** The label of another app the answer switches features on in, else its hid. */
export function appLabelOf(review: IAppReviewData | undefined, appHid: string): string {
    return review?.alsoActivates?.find((also) => also.app === appHid)?.label ?? appHid;
}

/** What an activation switched on, named: the own features, and per other app its label with its features. */
export interface IActivationResult {
    activated: Array<string>;
    alsoActivated: Array<{ app: string; features: Array<string> }>;
}

/**
 * The names of what an activation switched on, from the review that was run. A feature of another
 * app is named by its own label there, since its app is named next to it. A hid the review does
 * not name stays a hid.
 */
export function activationResultOf(answer: IAppFeatureActivation, review: IAppReviewData | undefined): IActivationResult {
    return {
        activated: answer.activated.map((hid) => unitLabelOf(review, hid)),
        alsoActivated: (answer.alsoActivated ?? []).map(({ app, features }) => {
            const also = review?.alsoActivates?.find((candidate) => candidate.app === app);
            return {
                app: appLabelOf(review, app),
                features: features.map((hid) => also?.features.find((feature) => feature.hid === hid)?.label ?? hid),
            };
        }),
    };
}
