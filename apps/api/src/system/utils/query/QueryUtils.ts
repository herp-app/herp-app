import type { IListFilter, IListSort } from "./IQuery.js";
import type { IFilter } from "herp-types";
import Joi from "joi";
import { populateByLevel } from "../../schemas/SchemaUtils.js";

/**
 * @file Helpers for list queries: parse and check the generic list parameters
 * (limit, skip, sort, filter, populate, q) and match the free-text `q` on
 * in-memory config lists.
 */

/** The fields the free-text `q` looks at on an in-memory config list. */
const FREE_TEXT_FIELDS = ["name", "label", "description"];

/**
 * Checks if an item of an in-memory config list (entities, bundles, apps, ...)
 * matches the free-text `q`. Every word of `q` must be found, case-insensitive,
 * in the name, label or description. An empty `q` matches every item.
 * Content lists do not use this, they search with the search engine or Mongo.
 */
export function matchesFreeText(item: object, q?: string): boolean {
    const words = q?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    if (words.length === 0) {
        return true;
    }
    const text = FREE_TEXT_FIELDS
        .map(key => Reflect.get(item, key))
        .filter((value): value is string => typeof value === "string")
        .join(" ")
        .toLowerCase();
    return words.every(word => text.includes(word));
}

export function buildQueryParameters(params?: {
    limit?: number;
    skip?: number;
    filter?: string | IListFilter | IFilter;
    sort?: string | IListSort;
    populate?: string | string[], 
    populateLevel?: number; 
    q?: string;
}) {
    const limit = params && params.limit !== undefined ? params.limit : -1;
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
        populate: params?.populate,
        populateByLevel: params?.populateLevel,
        q: params?.q?.trim() || undefined,
    };

}