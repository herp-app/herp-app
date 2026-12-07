import _ from "lodash";
import { Meilisearch, MeilisearchApiError } from "meilisearch";
import type { Hit, SearchParams } from "meilisearch";
import type { IFilter } from "herp-types";
import type {
    SearchDocument,
    SearchEngine,
    SearchIndexSchema,
    SearchQuery,
    SearchResult,
    SearchHit,
    SearchTarget,
} from "../../system/search/SearchEngine.js";

/**
 * @file The production search engine on Meilisearch: index settings from the herp index schema,
 * the IFilter AST translated into a Meilisearch filter, single, multi-index and federated
 * searches. The engine-neutral text options (search-on paths, all words, minimum score, score per
 * hit) map onto Meilisearch's own search parameters.
 */

/** Document key Meilisearch uses as primary key. `_hid` cannot be used directly
 *  because it contains a `.`, which is not a valid Meilisearch document id. */
const PRIMARY_KEY = "_id";

/** Map a herp `_hid` ("Type.<24hex>") to a Meilisearch-safe document id. */
function meiliId(hid: string): string {
    return hid.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Thrown when an {@link IFilter} contains an operator the Meilisearch engine
 * cannot express. The REST layer maps this to a 400 — never a silent fallback.
 */
export class UnsupportedSearchFilterError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "UnsupportedSearchFilterError";
    }
}

const COMPARISON: Record<string, string> = { $gt: ">", $lt: "<", $gte: ">=", $lte: "<=" };

function formatValue(value: unknown): string {
    if (typeof value === "number" || typeof value === "boolean") {
        return String(value);
    }
    if (typeof value === "string") {
        return JSON.stringify(value);
    }
    throw new UnsupportedSearchFilterError(
        `Unsupported filter value type: ${value === null ? "null" : typeof value}`,
    );
}

function translateOps(field: string, ops: Record<string, unknown>): string {
    const clauses: string[] = [];
    for (const [op, val] of Object.entries(ops)) {
        switch (op) {
            case "$eq":
                clauses.push(val === null ? `${field} IS NULL` : `${field} = ${formatValue(val)}`);
                break;
            case "$ne":
                clauses.push(val === null ? `${field} IS NOT NULL` : `${field} != ${formatValue(val)}`);
                break;
            case "$in":
                if (!Array.isArray(val)) {
                    throw new UnsupportedSearchFilterError(`$in expects an array on "${field}"`);
                }
                clauses.push(`${field} IN [${val.map(formatValue).join(", ")}]`);
                break;
            case "$gt":
            case "$lt":
            case "$gte":
            case "$lte":
                clauses.push(`${field} ${COMPARISON[op]} ${formatValue(val)}`);
                break;
            case "$exists":
                clauses.push(val === false ? `${field} NOT EXISTS` : `${field} EXISTS`);
                break;
            case "$not":
                clauses.push(`NOT (${translateOps(field, val as Record<string, unknown>)})`);
                break;
            case "$regex":
                throw new UnsupportedSearchFilterError(`$regex is not supported by the Meilisearch engine ("${field}")`);
            default:
                throw new UnsupportedSearchFilterError(`Unsupported filter operator "${op}" on "${field}"`);
        }
    }
    return clauses.length > 1 ? `(${clauses.join(" AND ")})` : clauses[0];
}

function translateFields(fields: Record<string, unknown>): string | undefined {
    const clauses: string[] = [];
    for (const [key, value] of Object.entries(fields)) {
        // `$text` is free-text, handled by the adapter before translation.
        if (key === "$text") {
            continue;
        }
        if (key === "$and" || key === "$or" || key === "$nor") {
            if (!Array.isArray(value)) {
                throw new UnsupportedSearchFilterError(`${key} expects an array`);
            }
            const sub = value
                .map((v) => translateFields(v as Record<string, unknown>))
                .filter((s): s is string => Boolean(s));
            if (sub.length === 0) {
                continue;
            }
            if (key === "$nor") {
                clauses.push(`NOT (${sub.join(" OR ")})`);
            } else {
                clauses.push(`(${sub.join(key === "$or" ? " OR " : " AND ")})`);
            }
            continue;
        }
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            clauses.push(translateOps(key, value as Record<string, unknown>));
        } else if (value === null) {
            clauses.push(`${key} IS NULL`);
        } else {
            clauses.push(`${key} = ${formatValue(value)}`);
        }
    }
    return clauses.length > 0 ? clauses.join(" AND ") : undefined;
}

/**
 * Translate the herp {@link IFilter} AST into a Meilisearch filter expression.
 * Pure and exported so it can be unit-tested without a live Meilisearch.
 * Throws {@link UnsupportedSearchFilterError} for anything outside the supported
 * operator subset (no silent fallback).
 */
export function buildMeiliFilter(filter?: IFilter): string | undefined {
    if (!filter?.fields) {
        return undefined;
    }
    return translateFields(filter.fields as Record<string, unknown>);
}

/**
 * The free-text options of a query as Meilisearch search parameters, for a single search and for
 * every query of a federated one alike: `searchOn` (the target's own, when it has one) restricts
 * the attributes, `matchAllWords` keeps every query word required, `minScore` drops hits below
 * the ranking score and `withScore` returns it.
 */
function textParams(query: SearchQuery, searchOn: string[] | undefined): SearchParams {
    return {
        ...(searchOn ? { attributesToSearchOn: searchOn } : {}),
        ...(query.matchAllWords ? { matchingStrategy: "all" as const } : {}),
        ...(query.minScore !== undefined ? { rankingScoreThreshold: query.minScore } : {}),
        ...(query.withScore ? { showRankingScore: true } : {}),
    };
}

function isMeiliCode(error: unknown, code: string): boolean {
    return error instanceof MeilisearchApiError && error.cause?.code === code;
}

/**
 * Production {@link SearchEngine} backed by Meilisearch. Maps the herp domain
 * model (index schema flags, IFilter AST) onto the Meilisearch SDK.
 */
/** How long one Meilisearch task may take before the adapter reports a timeout (10 minutes). */
const TASK_WAIT_TIMEOUT_MS = 10 * 60 * 1000;
/** How often a pending task is polled. */
const TASK_WAIT_INTERVAL_MS = 250;
/** The wait options of every task this adapter waits for. */
const TASK_WAIT_OPTIONS = { timeout: TASK_WAIT_TIMEOUT_MS, interval: TASK_WAIT_INTERVAL_MS };

export default class MeilisearchAdapter implements SearchEngine {
    private _client: Meilisearch;

    constructor(config: { host: string; apiKey?: string }) {
        this._client = new Meilisearch({
            host: config.host,
            apiKey: config.apiKey,
            // Every write here awaits its task. The SDK gives up after 5 s, which a reindex batch
            // of 500 documents exceeds on a busy instance — the task still runs, the call reports a
            // timeout, and a retried reindex queues behind it, so every later wait fails too.
            // Bounded rather than unlimited: a stalled Meilisearch must not hang the request forever.
            defaultWaitOptions: TASK_WAIT_OPTIONS,
        });
    }

    async defineIndex(name: string, schema: SearchIndexSchema): Promise<void> {
        try {
            // createIndex does not get the defaultWaitOptions from the SDK (still in 0.63), so
            // without them it gives up after 5 s. This fails when the queue is busy.
            await this._client.createIndex(name, { primaryKey: PRIMARY_KEY }).waitTask(TASK_WAIT_OPTIONS);
        } catch (error) {
            if (!isMeiliCode(error, "index_already_exists")) {
                throw error;
            }
        }
        await this._client.index(name).updateSettings({
            searchableAttributes: schema.searchableAttributes ?? ["*"],
            filterableAttributes: schema.filterableAttributes ?? [],
            sortableAttributes: schema.sortableAttributes ?? [],
            // Disable typo tolerance on exact attributes (serial/number ids) so a
            // query like "2619044" does not also match neighbours (2619043, …).
            typoTolerance: { disableOnAttributes: schema.exactAttributes ?? [] },
        }).waitTask();
    }

    async dropIndex(name: string): Promise<void> {
        try {
            await this._client.deleteIndex(name).waitTask();
        } catch (error) {
            if (!isMeiliCode(error, "index_not_found")) {
                throw error;
            }
        }
    }

    async health(): Promise<boolean> {
        return this._client.isHealthy();
    }

    async upsert(name: string, docs: SearchDocument[]): Promise<void> {
        if (docs.length === 0) {
            return;
        }
        const withId = docs.map((doc) => ({ ...doc, [PRIMARY_KEY]: meiliId(doc._hid) }));
        await this._client.index(name).addDocuments(withId, { primaryKey: PRIMARY_KEY }).waitTask();
    }

    async delete(name: string, hids: string[]): Promise<void> {
        if (hids.length === 0) {
            return;
        }
        await this._client.index(name).deleteDocuments(hids.map(meiliId)).waitTask();
    }

    async listIds(name: string): Promise<string[]> {
        const ids: string[] = [];
        const limit = 1000;
        let offset = 0;
        try {
            for (;;) {
                const res = await this._client.index(name).getDocuments<{ _hid: string }>({
                    fields: ["_hid"],
                    limit,
                    offset,
                });
                for (const doc of res.results) {
                    if (typeof doc._hid === "string") {
                        ids.push(doc._hid);
                    }
                }
                if (res.results.length < limit) {
                    break;
                }
                offset += res.results.length;
            }
        } catch (error) {
            if (isMeiliCode(error, "index_not_found")) {
                return [];
            }
            throw error;
        }
        return ids;
    }

    async search(name: string | string[], query: SearchQuery): Promise<SearchResult> {
        const { q, filter, sort } = this._prepare(query);
        const page = Math.max(1, query.page ?? 1);
        const limit = query.limit ?? 20;

        if (Array.isArray(name)) {
            return this._multiSearch(name, query, q, filter, sort, page, limit);
        }

        const params: SearchParams = {
            ...(filter ? { filter } : {}),
            ...(sort ? { sort } : {}),
            page,
            hitsPerPage: limit,
            ...(query.highlight?.length
                ? { attributesToHighlight: query.highlight, highlightPreTag: "<em>", highlightPostTag: "</em>" }
                : {}),
            ...(query.facets?.length ? { facets: query.facets } : {}),
            ...textParams(query, query.searchOn),
        };

        const res = await this._client.index(name).search(q ?? null, params);
        const result: SearchResult = {
            hits: res.hits.map((hit) => this._toHit(hit, query)),
            total: res.totalHits ?? res.estimatedTotalHits ?? res.hits.length,
            page,
        };
        if (res.facetDistribution) {
            result.facets = res.facetDistribution;
        }
        return result;
    }

    async multiSearch(targets: SearchTarget[], query: SearchQuery): Promise<SearchResult> {
        const page = Math.max(1, query.page ?? 1);
        const limit = query.limit ?? 20;
        const sort = query.sort?.map((s) => `${s.field}:${s.dir}`);

        const res = await this._client.multiSearch({
            federation: { limit, offset: (page - 1) * limit },
            queries: targets.map((target) => {
                const filter = buildMeiliFilter(target.filter);
                return {
                    indexUid: target.index,
                    q: query.q ?? "",
                    ...(filter ? { filter } : {}),
                    ...(sort ? { sort } : {}),
                    ...(query.highlight?.length
                        ? { attributesToHighlight: query.highlight, highlightPreTag: "<em>", highlightPostTag: "</em>" }
                        : {}),
                    ...textParams(query, target.searchOn ?? query.searchOn),
                };
            }),
        });
        return {
            hits: res.hits.map((hit) => this._toHit(hit, query)),
            total: res.estimatedTotalHits ?? res.hits.length,
            page,
        };
    }

    private async _multiSearch(
        names: string[],
        query: SearchQuery,
        q: string | undefined,
        filter: string | undefined,
        sort: string[] | undefined,
        page: number,
        limit: number,
    ): Promise<SearchResult> {
        const res = await this._client.multiSearch({
            federation: { limit, offset: (page - 1) * limit },
            queries: names.map((indexUid) => ({
                indexUid,
                q: q ?? "",
                ...(filter ? { filter } : {}),
                ...(sort ? { sort } : {}),
                ...(query.highlight?.length
                    ? { attributesToHighlight: query.highlight, highlightPreTag: "<em>", highlightPostTag: "</em>" }
                    : {}),
                ...textParams(query, query.searchOn),
            })),
        });
        return {
            hits: res.hits.map((hit) => this._toHit(hit, query)),
            total: res.estimatedTotalHits ?? res.hits.length,
            page,
        };
    }

    private _prepare(query: SearchQuery): { q?: string; filter?: string; sort?: string[] } {
        let q = query.q;
        const fields: Record<string, unknown> | undefined = query.filter?.fields ? { ...query.filter.fields } : undefined;
        if (fields?.$text) {
            const search = (fields.$text as { $search?: unknown }).$search;
            if (typeof search === "string") {
                q = [q, search].filter(Boolean).join(" ");
            }
            delete fields.$text;
        }
        const filter = fields ? buildMeiliFilter({ fields } as unknown as IFilter) : undefined;
        const sort = query.sort?.map((s) => `${s.field}:${s.dir}`);
        return { q, filter, sort };
    }

    /**
     * A Meilisearch hit as a {@link SearchHit}: identity, the requested highlights and — when the
     * query asked for it — the ranking score (a federated hit may carry only its weighted score).
     */
    private _toHit(hit: Hit, query: SearchQuery): SearchHit {
        const highlightPaths = query.highlight;
        const result: SearchHit = { _hid: hit._hid, _type: hit._type };
        if (query.withScore) {
            const score = hit._rankingScore ?? hit._federation?.weightedRankingScore;
            if (typeof score === "number") {
                result._score = score;
            }
        }
        if (highlightPaths?.length && hit._formatted) {
            const highlight: Record<string, string> = {};
            for (const path of highlightPaths) {
                const value = _.get(hit._formatted, path);
                if (typeof value === "string") {
                    highlight[path] = value;
                }
            }
            if (Object.keys(highlight).length > 0) {
                result._highlight = highlight;
            }
        }
        return result;
    }
}
