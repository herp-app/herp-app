import _ from "lodash";
import { Query } from "mingo";
import type {
    SearchDocument,
    SearchEngine,
    SearchIndexSchema,
    SearchQuery,
    SearchResult,
    SearchHit,
    SearchSort,
    SearchTarget,
} from "../../system/search/SearchEngine.js";

/**
 * @file The in-memory search engine: mingo for the structured filter, case-insensitive substring
 * matching per query word for the free text (all string values, the searchable attributes or the
 * query's search-on paths), with the share of matched words as the relevance score. The fallback
 * without a Meilisearch host and the engine under unit tests.
 */

interface InMemoryIndex {
    schema: SearchIndexSchema;
    docs: Map<string, SearchDocument>;
}

/**
 * An in-memory {@link SearchEngine} backed by `mingo` for the structured filter
 * (IFilter.fields is already a Mongo-style query object) plus substring matching
 * for free-text `q`.
 *
 * Serves as the **fallback engine** when no Meilisearch host is configured —
 * local development works without running a Meilisearch container — and as the
 * engine under unit tests, which keeps the {@link SearchEngine} port honest.
 * For production use the {@link MeilisearchAdapter}.
 */
export default class InMemorySearchAdapter implements SearchEngine {
    private _indexes = new Map<string, InMemoryIndex>();

    async defineIndex(name: string, schema: SearchIndexSchema): Promise<void> {
        const existing = this._indexes.get(name);
        if (existing) {
            existing.schema = schema;
            return;
        }
        this._indexes.set(name, { schema, docs: new Map() });
    }

    async dropIndex(name: string): Promise<void> {
        this._indexes.delete(name);
    }

    async health(): Promise<boolean> {
        return true;
    }

    async upsert(name: string, docs: SearchDocument[]): Promise<void> {
        const index = this._requireIndex(name);
        for (const doc of docs) {
            index.docs.set(doc._hid, doc);
        }
    }

    async delete(name: string, hids: string[]): Promise<void> {
        const index = this._requireIndex(name);
        for (const hid of hids) {
            index.docs.delete(hid);
        }
    }

    async listIds(name: string): Promise<string[]> {
        const index = this._indexes.get(name);
        return index ? [...index.docs.keys()] : [];
    }

    async search(name: string | string[], query: SearchQuery): Promise<SearchResult> {
        const names = Array.isArray(name) ? name : [name];
        const indexes = names.map((n) => this._requireIndex(n));

        let docs: SearchDocument[] = indexes.flatMap((index) => [...index.docs.values()]);

        // Structured filter via mingo. `$text` is not a mingo operator — pull it
        // out and fold its search term into the free-text path.
        let freeText = query.q;
        const fields: Record<string, unknown> | undefined = query.filter?.fields ? { ...query.filter.fields } : undefined;
        if (fields?.$text) {
            const search = (fields.$text as { $search?: unknown }).$search;
            if (typeof search === "string") {
                freeText = [freeText, search].filter(Boolean).join(" ");
            }
            delete fields.$text;
        }
        if (fields && Object.keys(fields).length > 0) {
            const mingoQuery = new Query(fields);
            docs = mingoQuery.find(docs).all() as SearchDocument[];
        }

        // Free-text: case-insensitive substring match per query word across the
        // query's search-on paths, or else the searchable attributes (union of the
        // queried indexes' schemas; `*` or none means every string value). The share
        // of matched words is the relevance score; without a query every document
        // scores 1, as an engine's placeholder search does.
        const words = this._words(freeText);
        const scores = new Map<SearchDocument, number>();
        if (words.length > 0) {
            const searchablePaths = query.searchOn ?? _.uniq(
                indexes.flatMap((index) => index.schema.searchableAttributes ?? []),
            );
            const everyValue = !query.searchOn && (searchablePaths.length === 0 || searchablePaths.includes("*"));
            docs = docs.filter((doc) => {
                const matched = this._matchedWords(doc, words, everyValue ? undefined : searchablePaths);
                const score = matched / words.length;
                if (matched === 0 || (query.matchAllWords && matched < words.length) || (query.minScore !== undefined && score < query.minScore)) {
                    return false;
                }
                scores.set(doc, score);
                return true;
            });
        }

        const total = docs.length;

        const facets = this._computeFacets(docs, query.facets);

        // The explicit sort first, then the score (stable, so the sort breaks ties) — when scores are
        // returned, and for free text without a sort: the engine ranks documents matching more of the
        // words first, so one that matches a single word never comes before the one matching all.
        const sortedByField = this._applySort(docs, query.sort);
        const ranked = query.withScore || (words.length > 0 && !query.sort?.length);
        const sorted = ranked
            ? [...sortedByField].sort((a, b) => (scores.get(b) ?? 1) - (scores.get(a) ?? 1))
            : sortedByField;

        const page = Math.max(1, query.page ?? 1);
        const limit = query.limit ?? 20;
        const start = (page - 1) * limit;
        const pageDocs = sorted.slice(start, start + limit);

        const hits: SearchHit[] = pageDocs.map((doc) => {
            const hit: SearchHit = { _hid: doc._hid, _type: doc._type };
            if (query.withScore) {
                hit._score = scores.get(doc) ?? 1;
            }
            const highlight = this._buildHighlight(doc, freeText, query.highlight);
            if (highlight) {
                hit._highlight = highlight;
            }
            return hit;
        });

        const result: SearchResult = { hits, total, page };
        if (facets) {
            result.facets = facets;
        }
        return result;
    }

    /**
     * Federated search across targets with per-target filters and search-on
     * paths. Merged hits keep target order (no true cross-index ranking — that is
     * Meilisearch's job) unless scores are returned, then they are ordered by
     * score (stable); filters/total/facets are still correct.
     */
    async multiSearch(targets: SearchTarget[], query: SearchQuery): Promise<SearchResult> {
        const page = Math.max(1, query.page ?? 1);
        const limit = query.limit ?? 20;

        const perTarget = await Promise.all(
            targets.map((target) => this.search(target.index, {
                ...query,
                filter: target.filter,
                searchOn: target.searchOn ?? query.searchOn,
                page: 1,
                limit: Number.MAX_SAFE_INTEGER,
            })),
        );

        const merged = perTarget.flatMap((r) => r.hits);
        const hits = query.withScore ? [...merged].sort((a, b) => (b._score ?? 0) - (a._score ?? 0)) : merged;
        const total = perTarget.reduce((sum, r) => sum + r.total, 0);
        const facets: Record<string, Record<string, number>> = {};
        for (const r of perTarget) {
            for (const [field, counts] of Object.entries(r.facets ?? {})) {
                facets[field] = facets[field] ?? {};
                for (const [value, count] of Object.entries(counts)) {
                    facets[field][value] = (facets[field][value] ?? 0) + count;
                }
            }
        }

        const start = (page - 1) * limit;
        const result: SearchResult = { hits: hits.slice(start, start + limit), total, page };
        if (Object.keys(facets).length > 0) {
            result.facets = facets;
        }
        return result;
    }

    private _requireIndex(name: string): InMemoryIndex {
        const index = this._indexes.get(name);
        if (!index) {
            throw new Error(`InMemorySearchAdapter: index "${name}" is not defined`);
        }
        return index;
    }

    /** The lowercased words of a free-text query (whitespace-separated); none for an empty one. */
    private _words(freeText: string | undefined): string[] {
        return _.uniq((freeText ?? "").toLowerCase().split(/\s+/).filter((word) => word.length > 0));
    }

    /**
     * How many of `words` occur (substring) in the document's text: the values
     * under `paths` (objects and arrays included, recursively), or every non-meta
     * value when `paths` is undefined.
     */
    private _matchedWords(doc: SearchDocument, words: string[], paths: string[] | undefined): number {
        const texts = (paths
            ? paths.flatMap((path) => this._collectStrings(_.get(doc, path), false))
            : this._collectStrings(doc)
        ).map((text) => text.toLowerCase());
        return words.filter((word) => texts.some((text) => text.includes(word))).length;
    }

    /** All string/number leaf values below `value`; at the root, meta attributes (`_…`) are left out. */
    private _collectStrings(value: unknown, isRoot = true): string[] {
        if (value === null || value === undefined) {
            return [];
        }
        if (Array.isArray(value)) {
            return value.flatMap((item) => this._collectStrings(item, false));
        }
        if (typeof value === "object") {
            return Object.entries(value as Record<string, unknown>).flatMap(([key, val]) =>
                isRoot && key.startsWith("_") ? [] : this._collectStrings(val, false),
            );
        }
        return [String(value)];
    }

    private _computeFacets(
        docs: SearchDocument[],
        facetPaths?: string[],
    ): Record<string, Record<string, number>> | undefined {
        if (!facetPaths || facetPaths.length === 0) {
            return undefined;
        }
        const facets: Record<string, Record<string, number>> = {};
        for (const path of facetPaths) {
            const counts: Record<string, number> = {};
            for (const doc of docs) {
                const value = _.get(doc, path);
                for (const single of Array.isArray(value) ? value : [value]) {
                    if (single === null || single === undefined) {
                        continue;
                    }
                    const key = String(single);
                    counts[key] = (counts[key] ?? 0) + 1;
                }
            }
            facets[path] = counts;
        }
        return facets;
    }

    private _applySort(docs: SearchDocument[], sort?: SearchSort[]): SearchDocument[] {
        if (!sort || sort.length === 0) {
            return docs;
        }
        return [...docs].sort((a, b) => {
            for (const { field, dir } of sort) {
                const av = _.get(a, field);
                const bv = _.get(b, field);
                if (av === bv) {
                    continue;
                }
                const order = av === undefined || av === null || av < bv ? -1 : 1;
                return dir === "desc" ? -order : order;
            }
            return 0;
        });
    }

    private _buildHighlight(
        doc: SearchDocument,
        freeText: string | undefined,
        highlightPaths?: string[],
    ): Record<string, string> | undefined {
        if (!highlightPaths || highlightPaths.length === 0 || !freeText || !freeText.trim()) {
            return undefined;
        }
        const needle = freeText.trim();
        const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const pattern = new RegExp(escaped, "gi");
        const highlight: Record<string, string> = {};
        for (const path of highlightPaths) {
            const value = _.get(doc, path);
            if (typeof value === "string" && value.toLowerCase().includes(needle.toLowerCase())) {
                highlight[path] = value.replace(pattern, (match) => `<em>${match}</em>`);
            }
        }
        return Object.keys(highlight).length > 0 ? highlight : undefined;
    }
}
