import BaseCollection, { IValues } from "../fields/BaseCollection";
import { deepOmit } from "../utils/helper";
import FilterSchema from "./FilterSchema";

type FilterType<T> = {
    $in?: Array<T>,
    $eq?: T,
    $ne?: T,
    $regex?: T,
    $gt?: T,
    $lt?: T,
    $gte?: T,
    $lte?: T,
    $exists?: boolean,
    $not?: FilterType<T>,
};

export type IFilter<T extends IValues = IValues> = {
    [Property in keyof T]?: FilterType<T[Property]>;
};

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
        const output = super.getValuesSave();

        return deepOmit(output, ["_hid"]) as IFilter;
    }
}