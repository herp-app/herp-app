
import type { ILayoutEmbedded as ILayoutEmbeddedBase } from "herp-types";
import type { IMicroservice } from "../../microservices/Microservice.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import BaseCollection from "../../fields/BaseCollection.js";
import ReferenceValue from "../../fields/fields/ReferenceValue.js";
import LayoutEmbeddedSchema from "./LayoutEmbeddedSchema.js";


export interface ILayoutEmbedded extends OverrideKeys<ILayoutEmbeddedBase, {
    embeddedType: {
        microservice?: {
            microservice: ReferenceValue<"Microservice"> | IMicroservice | string;
            endpoint: string;
        };
        custom?: {
            url: string;
        };
    };
}> {}



/**
 * An LayoutEmbedded is a configuration to load external resources  in the frontend.
 *
 * @export
 * @class LayoutEmbedded
 * @extends {BaseCollection}
 */
export default class LayoutEmbedded extends BaseCollection {

    declare protected _schema: LayoutEmbeddedSchema;
    declare protected _values: ILayoutEmbedded;
    public get values(): ILayoutEmbedded {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: string;
    public readonly label: string;
    public readonly embeddedType: ILayoutEmbedded["embeddedType"];


    constructor(values: ILayoutEmbedded, schema: LayoutEmbeddedSchema) {
        super(values, schema);

        this.bundle = this.values.bundle;
        this.name = this.values.name;
        this.label = this.values.label;
        this.embeddedType = this.values.embeddedType;
    }


    public get schema(): LayoutEmbeddedSchema {
        return this._schema;
    }

    getValuesSave(): ILayoutEmbedded {
        return super.getValuesSave() as ILayoutEmbedded;
    }
}