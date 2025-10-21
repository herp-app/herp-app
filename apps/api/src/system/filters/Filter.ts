import type { FilterType, IFilter as IFilterBase, IValuesFilter } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import { deepOmit } from "../utils/helper.js";
import FilterSchema from "./FilterSchema.js";


export interface IFilter<T extends MakeHidOptional<IValuesFilter> = MakeHidOptional<IValuesFilter>> extends OverrideKeys<IFilterBase, {}> {
    fields: {[Property in keyof T]?: FilterType<T[Property]>};
}

/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Layout
 * @extends {BaseCollection}
 */
export default class Filter extends BaseCollection {

    public readonly language: string;
    
    declare protected _schema: FilterSchema;
    declare protected _values: IFilter;
    public get values(): IFilter {
        return this._values;
    }


    constructor(values: IFilter, schema: FilterSchema) {
        super(values, schema);
}


    public get schema(): FilterSchema {
        return this._schema;
    }

    getValuesSave(): IFilter {
        const output = deepOmit(super.getValuesSave(), ["_hid"]) as IFilter;

        return {fields: {}, ...output};
    }
}