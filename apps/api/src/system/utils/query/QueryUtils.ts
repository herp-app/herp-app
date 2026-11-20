import type { IListFilter, IListSort } from "./IQuery.js";
import type { IFilter } from "herp-types";
import Joi from "joi";
// Unused here, but kept: under verbatimModuleSyntax the build keeps this import, so removing it
// would change the order in which the many services importing this file load SchemaUtils.
import { populateByLevel } from "../../schemas/SchemaUtils.js";

/**
 * @file Shared list-query helpers for the REST routes. buildQueryParameters parses a route's raw
 * querystring (limit, skip, sort, filter, populate, populateLevel) into the parameters the
 * resolvers read, under the names they read them; normalizePopulateLevel turns a requested
 * populate level into a whole, non-negative depth.
 */

export function buildQueryParameters(params?: {
    limit?: number;
    skip?: number;
    filter?: string | IListFilter | IFilter;
    sort?: string | IListSort;
    populate?: string | string[],
    populateLevel?: number;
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
        // Passed through as given: an absent level and level 0 mean different things to a
        // resolver (its own default vs. no population), so no default is applied here.
        populateLevel: params?.populateLevel,
    };

}

/**
 * A requested populate level as a depth a resolver can hand to populateByLevel: a whole,
 * non-negative number of reference hops. 0 means "populate nothing". An absent level, or one
 * that is not a finite number, takes the resolver's `fallback`, so a missing level never turns
 * into an unbounded walk of the reference graph.
 */
export function normalizePopulateLevel(level: number | undefined, fallback = 0): number {
    if (typeof level !== "number" || !Number.isFinite(level)) {
        return fallback;
    }
    return Math.max(0, Math.floor(level));
}
