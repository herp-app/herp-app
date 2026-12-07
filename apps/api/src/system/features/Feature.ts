import type { IFeature as IFeatureBase, IRequirement, Hid } from "herp-types";
import type { MakeHidOptional } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import type FeatureSchema from "./FeatureSchema.js";

/**
 * @file A feature: an optional part of a bundle, loaded from its document in the configuration tree
 * (`<bundle>/features/<name>/<name>.feature.yml`). It names its bundle, says whether an install
 * review offers it switched on, and lists what it needs from other units.
 */

export interface IFeature extends MakeHidOptional<IFeatureBase> {}

export default class Feature extends BaseCollection {

    public readonly name: string;
    public readonly label: string;
    public readonly description: string | undefined;
    /** The hid of the bundle the feature belongs to. */
    public readonly bundle: Hid<"Bundle">;
    declare protected _schema: FeatureSchema;
    declare protected _values: IFeature;
    public get values(): IFeature {
        return this._values;
    }

    constructor(values: IFeature, schema: FeatureSchema) {
        super(values, schema);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
    }

    public get schema(): FeatureSchema {
        return this._schema;
    }

    /** Whether an install review offers the feature switched on. */
    public get enabledByDefault(): boolean {
        return this.values.enabledByDefault === true;
    }

    /** The units the feature needs besides the core of its own bundle. */
    public get requires(): Array<IRequirement> {
        return this.values.requires ?? [];
    }

    cloneValues(): IFeature {
        return super.cloneValues() as IFeature;
    }
}
