import type { IListFilter, IListSort } from "./IQuery.js";
import type { IFilter } from "herp-types";
import Joi from "joi";
import { populateByLevel } from "../../schemas/SchemaUtils.js";

export function buildQueryParameters(params?: {
    limit?: number;
    skip?: number;
    filter?: string | IListFilter | IFilter;
    sort?: string | IListSort;
    populate?: string | string[], 
    populateLevel?: number; 
}) {
    const limit = params && params.limit !== undefined ? params.limit : undefined;
    const skip = params && params.skip ? params.skip : 0;
    
    const sortRaw = params && params.sort ? typeof params.sort === "string" ? JSON.parse(params.sort) : params.sort : {};
    const sortValidator = Joi.object().pattern(
        /^/,
        Joi.number().valid(-1, 1).required(),
    ).optional();
    const sort = sortValidator.validate(sortRaw);
    if (sort.error) {
        throw sort.error;
    }
    
    const filter = params && params.filter ? typeof params.filter  === "string" ? JSON.parse(params.filter) : params.filter : {};

    return {
        limit,
        skip,
        sort: sort.value,
        filter,
        populate: params.populate,
        populateByLevel: params.populateLevel,
    };

}