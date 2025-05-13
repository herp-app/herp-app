import { FilterType, IFilter as IFilterBase, IValuesFilter } from "herp-types";
import BaseCollection from "../fields/BaseCollection";
import { deepOmit } from "../utils/helper";
import FilterSchema from "./FilterSchema";
import { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers";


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
    
    protected _schema: FilterSchema;
    protected _values: IFilter;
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