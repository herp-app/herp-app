import type { IBundle } from "../bundles/Bundle.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { Hid } from "herp-types";
import { isHidOfType } from "herp-types";
import BundleService from "../bundles/BundleService.js";
import BaseCollection from "../fields/BaseCollection.js";
import { isOfType } from "../utils/helper.js";
import ContentSchema from "./ContentSchema.js";

/**
 * @file A content record. It holds the values of one record together with its schema, its entity
 * name and the hid of its bundle.
 */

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
    public readonly bundle: Hid<"Bundle">;
    declare protected _schema: ContentSchema;
    declare protected _values: IContent;
    public get values(): IContent {
        return this._values;
    }

    constructor(values: {bundle: string | Hid<"Bundle"> | IBundle, entity: string, values: IContent}, schema: ContentSchema) {
        super(values.values, schema);
        this.entity = values.entity;

        if (typeof values.bundle === "string" || (values.bundle && typeof (values.bundle as object) === "object" && !isOfType<IBundle>(values.bundle, "_hid"))) {
            // Plain hid string OR a Hid-branded string (the new shape).
            // Legacy String-wrapper instances (old ReferenceValue) also
            // fall here and collapse via `String(value)`.
            const raw = String(values.bundle);
            const loadedBundle = isHidOfType(raw, "Bundle") ? BundleService.getInstance().getBundleById(raw) : BundleService.getInstance().getBundleByName(raw);
            if (!loadedBundle) {
                throw new Error(`Error: Wrong data! Bundle ${raw} does not exist.`);
            }
            this.bundle = loadedBundle._hid.toString() as Hid<"Bundle">;
        } else if (isOfType<IBundle>(values.bundle, "_hid")) {
            this.bundle = String(values.bundle._hid) as Hid<"Bundle">;
        }
        this._values = values.values;
    }

    public get schema(): ContentSchema {
        return this._schema;
    }
}