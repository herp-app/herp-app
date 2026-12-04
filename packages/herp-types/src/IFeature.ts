import type { IValues } from "./general.js";

/**
 * @file A feature: an optional part of a bundle that an installation takes or leaves. Everything of a
 * bundle that names no feature is its core. A feature is installed when its document is loaded from
 * the configuration tree: it lies there, it builds and it is not marked deleted. A second document of
 * the same bundle and name with another hid is not loaded. The core of a bundle and each of its
 * features is a unit, and a unit says what other units it needs (`requires`).
 */

/** A unit another unit needs: the core of a bundle, or one feature of it. */
export interface IRequirement {
    /** The hid of the bundle. Without a feature it names the core of that bundle. */
    bundle: string;
    /** The hid of a feature of that bundle. */
    feature?: string;
    /** The name a message shows when the unit is missing on this instance. */
    label?: string;
}

export interface IFeature extends IValues {
    type: "feature";
    /** The hid of the bundle the feature belongs to. */
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** Whether an install review offers the feature switched on. */
    enabledByDefault?: boolean;
    /** The units this feature needs besides the core of its own bundle. */
    requires?: Array<IRequirement>;
}
