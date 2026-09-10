import type { IFilter } from "herp-types";
import type { SearchResult, SearchSort } from "./SearchEngine.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { dateFieldPaths, indexNameFor, rewriteDateRangeFilters } from "./searchDocument.js";
import { UnsupportedSearchFilterError } from "../../adapters/search/MeilisearchAdapter.js";
import { consoleError } from "../utils/helper.js";
import ContentService from "../content/ContentService.js";
import IndexerService from "./IndexerService.js";

/** One content type to search, with its already-resolved (permission) filter. */
export interface SearchTypeQuery {
    bundle: string;
    entity: string;
    filter?: IFilter;
}

/** Query parameters shared across all searched types. */
export interface SearchCommonQuery {
    q?: string;
    sort?: SearchSort[];
    page?: number;
    limit?: number;
    highlight?: string[];
    facets?: string[];
}

/**
 * Bridges {@link ContentResolver} to the {@link SearchEngine}: runs one engine
 * query per content type (each carrying that type's own permission filter) and
 * merges the results. A single type passes through with exact pagination; for
 * multiple types hits are concatenated and totals summed (cross-type ranking is
 * not unified — grouped by `_type` on the client).
 */
export default class SearchService {
    private static _instance: SearchService;

    public static getInstance(): SearchService {
        if (!SearchService._instance) {
            SearchService._instance = new SearchService();
        }
        return SearchService._instance;
    }

    public async search(types: SearchTypeQuery[], common: SearchCommonQuery): Promise<SearchResult> {
        const page = common.page ?? 1;
        if (types.length === 0) {
            return { hits: [], total: 0, page };
        }
        if (types.length === 1) {
            return this._searchType(types[0], common);
        }

        // Multiple types: federated multi-search merges them into one
        // relevance-ranked list (each type keeps its own permission filter).
        // Federated search is all-or-nothing — one missing index fails the whole
        // request — so only types whose index is known to exist take part (the
        // indexer creates them at boot; a type it could not create gets one more
        // try here). A left-out type has nothing indexed yet anyway.
        const searchable = await this._withIndex(types);
        if (searchable.length === 0) {
            return { hits: [], total: 0, page };
        }
        if (searchable.length === 1) {
            return this._searchType(searchable[0], common);
        }

        const engine = getSearchEngine();
        const targets = searchable.map((type) => ({ index: indexNameFor(type.bundle, type.entity), filter: this._rewriteFilter(type) }));
        try {
            return await engine.multiSearch(targets, { q: common.q, sort: common.sort, page, limit: common.limit, highlight: common.highlight, facets: common.facets });
        } catch (error) {
            if (error instanceof UnsupportedSearchFilterError) {
                throw error;
            }
            // Anything else (engine hiccup, an index dropped behind our back):
            // fall back to per-type queries which skip failing types.
            consoleError("Search: federated multi-search failed, falling back to per-type", error);
            const results = await Promise.all(searchable.map((type) => this._searchType(type, common)));
            return this._merge(results, page);
        }
    }

    /** The subset of `types` whose index exists (order kept). */
    private async _withIndex(types: SearchTypeQuery[]): Promise<SearchTypeQuery[]> {
        const indexer = IndexerService.getInstance();
        const known = await Promise.all(types.map((type) => indexer.ensureIndexFor(type.bundle, type.entity)));
        return types.filter((_, i) => known[i]);
    }

    private async _searchType(type: SearchTypeQuery, common: SearchCommonQuery): Promise<SearchResult> {
        const engine = getSearchEngine();
        try {
            return await engine.search(indexNameFor(type.bundle, type.entity), { ...common, filter: this._rewriteFilter(type) });
        } catch (error) {
            // A filter the engine can't express is a client error — surface it.
            if (error instanceof UnsupportedSearchFilterError) {
                throw error;
            }
            // Otherwise (e.g. a not-yet-indexed type) keep the search alive and
            // log; that type just contributes no hits.
            consoleError(`Search: query failed for ${type.bundle}/${type.entity}`, error);
            return { hits: [], total: 0, page: common.page ?? 1 };
        }
    }

    /**
     * Range operators on date-typed paths run against the numeric `__ts`
     * companion the index carries (Meilisearch compares numerically only).
     */
    private _rewriteFilter(type: SearchTypeQuery): IFilter | undefined {
        try {
            const datePaths = dateFieldPaths(ContentService.getInstance().getContentSchemaByName(type.bundle, type.entity));
            return rewriteDateRangeFilters(type.filter, datePaths);
        } catch {
            return type.filter;
        }
    }

    private _merge(results: SearchResult[], page: number): SearchResult {
        const hits = results.flatMap((r) => r.hits);
        const total = results.reduce((sum, r) => sum + r.total, 0);

        const facets: Record<string, Record<string, number>> = {};
        for (const result of results) {
            for (const [field, counts] of Object.entries(result.facets ?? {})) {
                facets[field] = facets[field] ?? {};
                for (const [value, count] of Object.entries(counts)) {
                    facets[field][value] = (facets[field][value] ?? 0) + count;
                }
            }
        }

        const merged: SearchResult = { hits, total, page };
        if (Object.keys(facets).length > 0) {
            merged.facets = facets;
        }
        return merged;
    }
}
