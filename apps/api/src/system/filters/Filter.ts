import type { FilterType, IFilter as IFilterBase, IValuesFilter } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import { deepOmit } from "../utils/helper.js";
import FilterSchema from "./FilterSchema.js";

/**
 * @file A filter built against its {@link FilterSchema}: the only filter the storage adapter and
 * the mingo-backed in-memory lists accept. Its clone is what those lists query with.
 */


export interface IFilter<T extends MakeHidOptional<IValuesFilter> = MakeHidOptional<IValuesFilter>> extends OverrideKeys<IFilterBase, {}> {
    fields: {[Property in keyof T]?: FilterType<T[Property]>};
}

/** Whether a value is a filter condition, an object of operators only (`{ $in: [...] }`). */
function isOperatorCondition(value: unknown): boolean {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        && Object.keys(value).length > 0
        && Object.keys(value).every((key) => key.startsWith("$"));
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

    cloneValues(): IFilter {
        // The build's own `_hid` goes; a condition on the record identity (`_hid: { $in: [...] }`,
        // inside `$or` / `$and` too) stays, or the in-memory lists would match every record on it.
        const output = deepOmit(super.cloneValues(), ["_hid"], (key, value) => !isOperatorCondition(value)) as IFilter;

        return {fields: {}, ...output};
    }
}