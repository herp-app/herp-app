import _ from "lodash";
import type { IFilter, ISchemaSearchConfig } from "herp-types";
import type { SearchHit, SearchResult, SearchSort, SearchTarget } from "./SearchEngine.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { COMPACT_SUFFIX, dateFieldPaths, exactPaths, indexNameFor, rewriteDateRangeFilters, searchTypeFor } from "./searchDocument.js";
import { UnsupportedSearchFilterError } from "../../adapters/search/MeilisearchAdapter.js";
import { consoleError } from "../utils/helper.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import IndexerService from "./IndexerService.js";

/**
 * @file Runs a content search across one or more types on the search engine: each type with its
 * own permission filter, one federated page or per-type queries, merged into one result. Free
 * text restricted to paths ({@link SearchCommonQuery.searchOn}) also covers the compact twin of
 * every exact path of a type, so an identifier typed without separators still matches.
 */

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
    /**
     * Attribute paths the free text is matched in; every searchable attribute when absent. Per
     * type, an exact path also searches its compact twin (`<path>__compact`).
     */
    searchOn?: string[];
    /** Every query word must match; by default the engine drops trailing words until something matches. */
    matchAllWords?: boolean;
    /** Hits whose relevance (0..1) is below this are left out. */
    minScore?: number;
    /** Return each hit's relevance (0..1) as {@link SearchHit._score}. */
    withScore?: boolean;
    /**
     * Per-type mode: query every type on its own with this page size instead of
     * one federated, relevance-ranked page. The hits are interleaved by type so
     * each type gets its share up front, `limit` caps the merged list, and
     * {@link SearchResult.totals} reports every type's estimated total — for a
     * result list where no single type crowds out the others.
     */
    perType?: number;
}

/**
 * Bridges {@link ContentResolver} to the {@link SearchEngine}: runs one engine
 * query per content type (each carrying that type's own permission filter) and
 * merges the results. A single type passes through with exact pagination; for
 * multiple types a federated multi-search yields one relevance-ranked page, or —
 * with {@link SearchCommonQuery.perType} — per-type queries interleaved by type
 * with a per-type total.
 */
export default class SearchService {
    private static _instance: SearchService;
    /** The failures of a type's query already in the system log, by type and message (see _searchType). */
    private _reportedFailures = new Set<string>();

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
            const single = await this._searchType(types[0], common);
            return common.perType ? { ...single, totals: { [searchTypeFor(types[0].bundle, types[0].entity)]: single.total } } : single;
        }

        // Multiple types: federated multi-search merges them into one
        // relevance-ranked list (each type keeps its own permission filter).
        // Federated search is all-or-nothing — one missing index fails the whole
        // request — so only types whose index is known to exist take part (the
        // indexer creates them at boot; a type it could not create gets one more
        // try here). A left-out type has nothing indexed yet anyway.
        const searchable = await this._withIndex(types);
        if (common.perType) {
            // Per-type mode: every type answers on its own (a failing type
            // contributes nothing, see _searchType); a type without an index
            // counts as 0 in the totals.
            const results = await Promise.all(searchable.map((type) => this._searchType(type, { ...common, limit: common.perType })));
            return this._mergePerType(types, searchable, results, page, common.limit);
        }
        if (searchable.length === 0) {
            return { hits: [], total: 0, page };
        }
        if (searchable.length === 1) {
            return this._searchType(searchable[0], common);
        }

        const engine = getSearchEngine();
        const targets = searchable.map((type): SearchTarget => ({
            index: indexNameFor(type.bundle, type.entity),
            filter: this._rewriteFilter(type),
            ...(common.searchOn ? { searchOn: this._searchOnFor(type, common.searchOn) } : {}),
        }));
        try {
            return await engine.multiSearch(targets, {
                q: common.q,
                sort: common.sort,
                page,
                limit: common.limit,
                highlight: common.highlight,
                facets: common.facets,
                searchOn: common.searchOn,
                matchAllWords: common.matchAllWords,
                minScore: common.minScore,
                withScore: common.withScore,
            });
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
            return await engine.search(indexNameFor(type.bundle, type.entity), {
                ...common,
                filter: this._rewriteFilter(type),
                searchOn: this._searchOnFor(type, common.searchOn),
            });
        } catch (error) {
            // A filter the engine can't express is a client error — surface it.
            if (error instanceof UnsupportedSearchFilterError) {
                throw error;
            }
            // Otherwise (e.g. a not-yet-indexed type) keep the search alive and
            // log; that type just contributes no hits.
            consoleError(`Search: query failed for ${type.bundle}/${type.entity}`, error);
            this._reportFailure(type, error);
            return { hits: [], total: 0, page: common.page ?? 1 };
        }
    }

    /**
     * Puts the failure of a type's query in the system log, once per type and message, so missing
     * hits have a visible cause. The engine filters only by the attributes an index declares
     * filterable (the entity's search fields, the owner and the meta attributes, see
     * buildIndexSchema): a role's read filter on another attribute fails every search of the type
     * for that role, until the attribute is made filterable and the type reindexed.
     */
    private _reportFailure(type: SearchTypeQuery, error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        const key = `${type.bundle}/${type.entity}\n${message}`;
        if (this._reportedFailures.has(key)) {
            return;
        }
        this._reportedFailures.add(key);
        SystemLogMessageService.getInstance().log({
            message: `Search finds nothing in ${type.bundle}/${type.entity}: ${message}. A filter on an attribute the search index cannot filter by, such as one in a role's read filter, needs that attribute among the entity's filterable search fields and a reindex.`,
            variant: "warning",
            source: "server",
            category: "administration",
            readableOnUi: false,
            details: error instanceof Error ? error.stack : undefined,
        });
    }

    /**
     * The type's free-text paths: `searchOn` plus, after every exact path of the type's search
     * config, its compact twin — exact identifiers are split at their separators in the main
     * attribute, the twin matches `A2644001` against `A-2644001` (see COMPACT_SUFFIX).
     */
    private _searchOnFor(type: SearchTypeQuery, searchOn: string[] | undefined): string[] | undefined {
        if (!searchOn) {
            return undefined;
        }
        let exact: Set<string>;
        try {
            const search = EntityService.getInstance().getEntityByName(type.bundle, type.entity)?.values.search as ISchemaSearchConfig | undefined;
            exact = new Set(exactPaths(search));
        } catch {
            return searchOn;
        }
        return _.uniq(searchOn.flatMap((path) => (exact.has(path) ? [path, path + COMPACT_SUFFIX] : [path])));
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

    /**
     * Merge per-type results round-robin: the best hit of every type first, then
     * the second-best of every type, … (each type keeps its own ranking), capped
     * at `limit`. `totals` lists every requested type, 0 for those not searched.
     */
    private _mergePerType(requested: SearchTypeQuery[], searched: SearchTypeQuery[], results: SearchResult[], page: number, limit: number | undefined): SearchResult {
        const totals: Record<string, number> = {};
        for (const type of requested) {
            totals[searchTypeFor(type.bundle, type.entity)] = 0;
        }
        searched.forEach((type, i) => {
            totals[searchTypeFor(type.bundle, type.entity)] = results[i].total;
        });

        const interleaved: SearchHit[] = [];
        const longest = Math.max(0, ...results.map((r) => r.hits.length));
        for (let rank = 0; rank < longest; rank++) {
            for (const result of results) {
                if (rank < result.hits.length) {
                    interleaved.push(result.hits[rank]);
                }
            }
        }
        const merged = this._merge(results, page);
        merged.hits = limit !== undefined && limit >= 0 ? interleaved.slice(0, limit) : interleaved;
        merged.totals = totals;
        return merged;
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
