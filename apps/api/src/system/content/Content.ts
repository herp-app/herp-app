import type { IBundle } from "../bundles/Bundle.js";
import type { IValues } from "../fields/BaseCollection.js";
import BundleService from "../bundles/BundleService.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import { isOfType } from "../utils/helper.js";
import ContentSchema from "./ContentSchema.js";

export interface IContent extends IValues {}

/**
 * A Content that contains generic data and the schema
 *
 * @export
 * @class Content
 * @extends {BaseCollection}
 */
export default class Content extends BaseCollection {

    public readonly entity: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    declare protected _schema: ContentSchema;
    declare protected _values: IContent;
    public get values(): IContent {
        return this._values;
    }

    constructor(values: {bundle: string | ReferenceValue<"Bundle">, entity: string, values: IContent}, schema: ContentSchema) {
        super(values.values, schema);
        this.entity = values.entity;

        if (values.bundle instanceof ReferenceValue) {
            this.bundle = values.bundle;
        }
        if (typeof values.bundle === "string") {
            const loadedBundle = values.bundle.startsWith("Bundle.") ? BundleService.getInstance().getBundleById(values.bundle) : BundleService.getInstance().getBundleByName(values.bundle);

            if (!loadedBundle) {
                throw new Error(`Error: Wrong data! Bundle ${values.bundle.toString()} does not exist.`);
            }

            this.bundle = new ReferenceValue<"Bundle">(loadedBundle._hid.toString());
        }
        if (isOfType<IBundle>(values.bundle, "_hid")) {
            this.bundle = new ReferenceValue(values.bundle._hid.toString());
        }
        this._values = values.values;
    }

    public get schema(): ContentSchema {
        return this._schema;
    }
}