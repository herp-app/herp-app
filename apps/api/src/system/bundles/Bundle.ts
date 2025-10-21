import type { IBundle as IBundleBase } from "herp-types";
import type { ISchema } from "../schemas/ISchema.js";
import type { MakeHidOptional } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import BundleSchema from "./BundleSchema.js";

export interface IBundle extends MakeHidOptional<IBundleBase> {}

/**
 * A bundle that contains data and the schema
 *
 * @export
 * @class Bundle
 * @extends {BaseCollection}
 */
export default class Bundle extends BaseCollection {

    static schemaDefinition: ISchema = {
        type: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "type",
            fieldType: "string",
            label: "Type",
            protected: true,
            defaultValue: "bundle",
        },
        name: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "name",
            fieldType: "string",
            label: "Name",
            protected: true,
        },
        label: {
            type: "field",
            name: "label",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: "Label",
        },
        description: {
            type: "field",
            name: "description",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: "Description",
            optional: true,
        },
        icon: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "icon",
            fieldType: "string",
            label: "Icon",
            optional: true,
        },
    };

    public readonly name: string;
    public readonly label: string;
    public readonly description: string;
    public readonly icon: string;
    declare protected _schema: BundleSchema;
    declare protected _values: IBundle;
    public get values(): IBundle {
        return this._values;
    }

    constructor(values: IBundle, schema: BundleSchema) {
        super(values, schema);
        this.name = this.values.name as string;
        this.label = this.values.label as string;
        this.description = this.values.description as string;
        this.icon = this.values.icon as string;
    }

    public get schema(): BundleSchema {
        return this._schema;
    }

    getValuesSave(): IBundle {
        return super.getValuesSave() as IBundle;
    }
}