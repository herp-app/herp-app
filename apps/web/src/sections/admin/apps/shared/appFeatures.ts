import type { IAppInstallOptions, IAppReviewFeature, IAppReviewRequirement, IAppUpdateOptions, IField, ISchema, IValues } from "herp-types";
import { localFieldHid } from "../../../../utils/localFieldHid";
import { APP_FORM_BUNDLE } from "./appFormBundle";

/**
 * @file Pure helpers of the choice of features in the install, update and activation reviews. A
 * review is read once per choice, under a query key with the choice in sorted order, so two orders
 * of one set share one answer, and a removal by the path drops every choice. The Features section
 * shows one row per feature of the package, in package order. A row is either switchable by the
 * operator, or locked with the state the answer gives it (installed, already there, stays off,
 * needed by another unit, marked deleted), shown as a chip that the reviews and the Features tab
 * of the app page share. The form shows one checkbox per row, disabled when
 * locked, and the choice read back from it holds only switchable rows that are on. Two choices are
 * compared as sets, so a form that sends its values again does not ask the server again. Also the
 * hids an activation posts, checked against the answer on screen, and the bodies of the install and
 * update POST.
 */

/** The query key of a review: its path, then one part "features=<hid>" per chosen feature. */
type ReviewQueryKey = [string, ...Array<string>];

/** The query part of the explicit choice of no feature. */
const NO_FEATURE = "features=";

/**
 * The query key of the review of a choice. No choice is the path alone, the empty choice is
 * [path, "features="], and a choice names each hid once, sorted. The default query function joins
 * the parts into the query string.
 */
export function reviewQueryKey(path: string, choice?: ReadonlyArray<string>): ReviewQueryKey {
    if (choice === undefined) {
        return [path];
    }
    if (choice.length === 0) {
        return [path, NO_FEATURE];
    }
    return [path, ...[...new Set(choice)].sort().map((hid) => `${NO_FEATURE}${encodeURIComponent(hid)}`)];
}

/**
 * How a feature row looks:
 * - installed: its feature yml lies in the tree;
 * - alreadyThere: not installed, but its objects are, and this run takes it over;
 * - staysOff: its objects are there, but the run holds it back because a requirement fails;
 * - needed: off, and another unit of this run needs it, so it comes with the run;
 * - switchable: off, and the operator decides;
 * - markedDeleted: its feature yml is marked deleted, it is never delivered.
 */
export type FeatureLook = "installed" | "alreadyThere" | "staysOff" | "needed" | "switchable" | "markedDeleted";

/** The colour of a state chip. */
export type FeatureChipColor = "success" | "info" | "warning" | "default";

/** The chip of a row the operator cannot change, translated with `t`. A switchable row has none. */
export function featureChipOf(look: FeatureLook, t: (text: string) => string): { label: string; color: FeatureChipColor } | undefined {
    switch (look) {
        case "installed":
            return { label: t("Installed"), color: "success" };
        case "alreadyThere":
            return { label: t("Already there"), color: "info" };
        case "needed":
            return { label: t("Needed"), color: "info" };
        case "staysOff":
            return { label: t("Stays off"), color: "warning" };
        case "markedDeleted":
            return { label: t("Marked deleted"), color: "default" };
        default:
            return undefined;
    }
}

/** One row of the Features section. */
export interface IFeatureRow {
    hid: string;
    /** The key of its checkbox in the form. */
    key: string;
    label: string;
    name: string;
    description?: string;
    look: FeatureLook;
    /** Whether the operator cannot change the checkbox. */
    locked: boolean;
    /** Whether the checkbox is checked. */
    on: boolean;
    /** The hids of the units that need it: Feature hids, or the Bundle hid of a core. */
    requiredBy: Array<string>;
    requires: Array<IAppReviewRequirement>;
}

/** The look of a feature, by its state in the answer. */
function lookOf(feature: IAppReviewFeature): FeatureLook {
    switch (feature.state) {
        case "installed":
            return "installed";
        case "alreadyThere":
            return feature.selected ? "alreadyThere" : "staysOff";
        case "markedDeleted":
            return "markedDeleted";
        default:
            return feature.requiredBy?.length ? "needed" : "switchable";
    }
}

/**
 * The key of a feature's checkbox: the part of its hid after the last ".". A form key with a dot
 * would be read as a nested path.
 */
export function featureKeyOf(hid: string): string {
    return hid.slice(hid.lastIndexOf(".") + 1);
}

/**
 * The rows of the Features section, in package order. A locked row shows what the answer selects.
 * A switchable row follows the operator's choice when there is one, else what the answer selects
 * (at an install without a choice, the features on by default).
 */
export function featureRowsOf(features: ReadonlyArray<IAppReviewFeature>, chosen?: ReadonlyArray<string>): Array<IFeatureRow> {
    return features.map((feature) => {
        const look = lookOf(feature);
        const locked = look !== "switchable";
        const on = locked || chosen === undefined ? feature.selected : chosen.includes(feature.hid);
        return {
            hid: feature.hid,
            key: featureKeyOf(feature.hid),
            label: feature.label,
            name: feature.name,
            ...(feature.description ? { description: feature.description } : {}),
            look,
            locked,
            on,
            requiredBy: feature.requiredBy ?? [],
            requires: feature.requires,
        };
    });
}

/**
 * The form schema: one optional checkbox per row, keyed by the row's key, disabled when locked.
 * The field hids are seeded by the feature hid, so the form keeps its fields when an answer
 * rebuilds the schema.
 */
export function featureChoiceSchema(rows: ReadonlyArray<IFeatureRow>): ISchema {
    const schema: ISchema = {};
    for (const row of rows) {
        const field: IField = {
            _hid: localFieldHid("boolean", `appFeature:${row.hid}`),
            type: "field",
            fieldType: "boolean",
            bundle: APP_FORM_BUNDLE,
            name: row.key,
            label: row.label,
            // Off is an answer too. The checkbox never has to be filled in.
            optional: true,
            ...(row.description ? { description: row.description } : {}),
            ...(row.locked ? { options: { disabled: true } } : {}),
        };
        schema[row.key] = field;
    }
    return schema;
}

/** The values of the form: each checkbox as its row shows it. */
export function featureChoiceValues(rows: ReadonlyArray<IFeatureRow>): IValues {
    const values: IValues = { _hid: "" };
    for (const row of rows) {
        values[row.key] = row.on;
    }
    return values;
}

/**
 * The choice in the form: the sorted hids of the switchable rows that are checked. A locked row
 * never counts, also when the form sends it as checked.
 */
export function chosenFromForm(rows: ReadonlyArray<IFeatureRow>, submitted: Readonly<Record<string, unknown>>): Array<string> {
    return rows.filter((row) => !row.locked && submitted[row.key] === true).map((row) => row.hid).sort();
}

/** Whether two choices name the same features, in any order. No choice is not the empty choice. */
export function sameChoice(a: ReadonlyArray<string> | undefined, b: ReadonlyArray<string> | undefined): boolean {
    if (a === undefined || b === undefined) {
        return a === b;
    }
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every((hid) => right.has(hid));
}

/**
 * The hids a later activation posts: the chosen features that the answer on screen still shows
 * off, sorted. A chosen feature another run switched on meanwhile is left out. Without such a
 * feature, the features that are already there and selected: the run takes them over, and that
 * counts as switching them on.
 * Never an installed, a needed or a marked deleted feature.
 */
export function activationChoiceOf(features: ReadonlyArray<IAppReviewFeature>, chosen: ReadonlyArray<string> | undefined): Array<string> {
    const stillOff = new Set(features.filter((feature) => feature.state === "off" && !feature.requiredBy?.length).map((feature) => feature.hid));
    const posted = [...new Set(chosen)].filter((hid) => stillOff.has(hid)).sort();
    if (posted.length) {
        return posted;
    }
    return features.filter((feature) => feature.state === "alreadyThere" && feature.selected).map((feature) => feature.hid).sort();
}

/**
 * The body of the install POST. The sidecars only when the wizard has a choice of them, the grant
 * for the default user role only when the operator switched it off, and the features whenever the
 * operator made a choice, the empty one included. Undefined when there is nothing to send.
 */
export function installBodyOf({ sidecars, grantUserRole, features }: {
    sidecars?: Record<string, boolean>;
    grantUserRole: boolean;
    features?: ReadonlyArray<string>;
}): IAppInstallOptions | undefined {
    const body: IAppInstallOptions = {
        ...(sidecars ? { sidecars } : {}),
        ...(grantUserRole ? {} : { userRolePermissions: false }),
        ...(features !== undefined ? { features: [...features] } : {}),
    };
    return Object.keys(body).length ? body : undefined;
}

/** The body of the update POST: the features only when the choice names one, else no body. */
export function updateBodyOf(features?: ReadonlyArray<string>): IAppUpdateOptions | undefined {
    return features?.length ? { features: [...features] } : undefined;
}
