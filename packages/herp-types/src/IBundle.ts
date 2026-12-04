import type { IValues } from "./general.js";
import type { IRequirement } from "./IFeature.js";

/**
 * @file A bundle. What it holds without naming a feature is its core, and `requires` says what the
 * core needs from other bundles.
 */

export interface IBundle extends IValues {
    type: "bundle";
    name: string;
    label: string;
    description?: string;
    icon?: string;
    /** The units the core of this bundle needs: cores and features of other bundles. */
    requires?: Array<IRequirement>;
}