/**
 * @file The query of the REST content reads (populate, level, page, sort, filter) and its caps that
 * both the core and its clients need.
 */

/**
 * The most populate paths (`populate=`) one REST content read takes; the core refuses more with
 * 400. Each asked path lets populateByPath expand a hid below it once more for free, so this cap
 * also bounds those free expansions. Clients that build populate paths (the mcp app) check it
 * before they read.
 */
export const MAX_POPULATE_PATHS = 32;

export interface RestApiQueryString {
    populate?: string | string[], 
    populateLevel?: number; 
    limit?: number, 
    skip?: number, 
    sort?: string, 
    filter?: string 
}