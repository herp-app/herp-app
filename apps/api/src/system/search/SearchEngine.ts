import type { IFilter } from "herp-types";

/**
 * @file The search engine contract that every search backend implements, with its index schema,
 * query, hit, result and document shapes. A query can limit the free text to some attribute
 * paths and can ask that every query word matches. It can also ask for the relevance score
 * (0..1) of each hit.
 */

/**
 * Index definition the engine needs to set up an index: which attributes are
 * full-text searchable, filterable and sortable. Attribute names may be nested
 * paths (dot notation, e.g. `customer.name`) when reference subdocs are inlined.
 */
export interface SearchIndexSchema {
    searchableAttributes?: string[];
    filterableAttributes?: string[];
    sortableAttributes?: string[];
    /** Attributes matched exactly (typo tolerance disabled) — e.g. serial/number ids. */
    exactAttributes?: string[];
}

export interface SearchSort {
    field: string;
    dir: "asc" | "desc";
}

/**
 * A search request, expressed in herp domain terms (the existing {@link IFilter}
 * AST, not an engine DSL). The engine adapter decides what it can express and
 * throws on anything it cannot translate.
 */
export interface SearchQuery {
    /** Free-text query. */
    q?: string;
    /** Structured filter (existing AST). */
    filter?: IFilter;
    sort?: SearchSort[];
    /** 1-based page number. Default 1. */
    page?: number;
    /** Page size. Default 20. */
    limit?: number;
    /** Attribute paths to return highlighted snippets for. */
    highlight?: string[];
    /** Attribute paths to compute facet counts for. */
    facets?: string[];
    /** Attribute paths (leaf paths) the free text is matched in; every searchable attribute when absent. */
    searchOn?: string[];
    /** Every query word must match; by default the engine drops trailing words until something matches. */
    matchAllWords?: boolean;
    /** Hits whose relevance (0..1) is below this are left out. */
    minScore?: number;
    /** Return each hit's relevance (0..1) as {@link SearchHit._score}. */
    withScore?: boolean;
}

export interface SearchHit {
    _hid: string;
    _type: string;
    _highlight?: Record<string, string>;
    _facetSnippets?: Record<string, string>;
    /** Relevance of the hit, 0..1 — only when the query asked for it ({@link SearchQuery.withScore}). */
    _score?: number;
}

export interface SearchResult {
    hits: SearchHit[];
    total: number;
    /** 1-based page number echoed back. */
    page: number;
    facets?: Record<string, Record<string, number>>;
    /**
     * Estimated total per searched type (`bundle__entity`, every searched type
     * — also those with 0). Only present on a per-type search
     * ({@link SearchCommonQuery.perType}).
     */
    totals?: Record<string, number>;
}

/**
 * A document as stored in the index: identity plus the (possibly
 * reference-inlined) entity field values.
 *
 * No denormalized access control. Read permissions are enforced live at query
 * time — `ContentResolver.search` merges the user's current permission
 * read-filter (an IFilter over field values) into the query, and hydration runs
 * through the Provider, which applies field-level masking. `_tenant` is kept as
 * a normalized filterable attribute.
 */
export interface SearchDocument {
    _hid: string;
    _type: string;
    _tenant?: string;
    [key: string]: unknown;
}

/**
 * The persistence-independent search engine contract. Shaped around herp domain
 * needs (FilterAST, schema flags), not engine-feature parity. Two implementations
 * exist: {@link MeilisearchAdapter} (production) and an in-memory adapter (tests,
 * port discipline).
 */
/** One index to query in a federated {@link SearchEngine.multiSearch}, with its own filter. */
export interface SearchTarget {
    index: string;
    filter?: IFilter;
    /** This index's own {@link SearchQuery.searchOn}; takes the place of the query's when given. */
    searchOn?: string[];
}

export interface SearchEngine {
    defineIndex(name: string, schema: SearchIndexSchema): Promise<void>;
    dropIndex(name: string): Promise<void>;

    upsert(name: string, docs: SearchDocument[]): Promise<void>;
    delete(name: string, hids: string[]): Promise<void>;

    /**
     * All content `_hid`s currently stored in the index, paginated internally.
     * Returns `[]` for an index that does not exist. Used by drift repair to
     * find entries the index holds but the source of truth no longer has.
     */
    listIds(name: string): Promise<string[]>;

    search(name: string | string[], query: SearchQuery): Promise<SearchResult>;

    /**
     * Federated search across multiple indexes, each with its own filter, merged
     * into a single relevance-ranked result. `query.filter` is ignored (per-target
     * filters apply). Used for cross-type search with per-type permission filters.
     */
    multiSearch(targets: SearchTarget[], query: SearchQuery): Promise<SearchResult>;

    /** Whether the backing engine is reachable. Used for a startup probe. */
    health(): Promise<boolean>;
}
