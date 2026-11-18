import type { ITimelineEntry, ITimelinePage, ITimelineSource, IValues as IValuesEntry } from "herp-types";
import type { IFilter } from "../filters/Filter.js";
import VersionService from "../versions/VersionService.js";
import CommentService from "../comments/CommentService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import FilterService from "../filters/FilterService.js";
import { stripSensitive } from "../utils/sensitiveValues.js";

/**
 * @file Timeline aggregator (permission-less): merges the versions, comments and plug-in sources of
 * one parent record into a paged, newest-first feed, and counts the events of those sources without
 * loading them. The resolver decides which sources and rows the caller may read.
 */

/**
 * The caller's read access to the rows of one plug-in entity, decided by the resolver: the filter
 * conditions merged LAST into the source's query (the role's read filter, the owner scope of a
 * guarded entity), so the page is cut from the rows the caller may see, and the projection of each
 * row (field masks), which leaves a row out by returning undefined.
 */
export interface ITimelinePluginAccess {
    scope: Record<string, unknown>;
    project: (values: IValuesEntry) => IValuesEntry | undefined;
}

/** Which sources to aggregate (already permission-filtered by the resolver). */
export interface ITimelineFetch {
    versions: boolean;
    comments: boolean;
    plugins: ITimelineSource[];
    /** Per plug-in entity id: how the caller may read its rows (see {@link ITimelinePluginAccess}). */
    pluginAccess?: Record<string, ITimelinePluginAccess>;
    /** The projection of each version entry (what the caller may see of the parent's history). */
    projectVersion?: (version: IValuesEntry) => IValuesEntry;
    /** Cap entries per source (designer preview keeps it concise). Unset = all. */
    limitPerSource?: number;
    /** ISO timestamp cursor — only entries strictly older than this are returned
     *  ("load older"). Unset = newest page. */
    before?: string;
    /** Page window size (entries returned). Defaults to {@link DEFAULT_PAGE_SIZE}. */
    pageSize?: number;
}

/** Default timeline page size when the config sets none. */
export const DEFAULT_PAGE_SIZE = 50;

function toIso(value: unknown): string {
    if (value instanceof Date) { return value.toISOString(); }
    if (typeof value === "string") { return value; }
    return "";
}

/**
 * Timeline feed aggregator (permission-less). Pulls the enabled sources for a
 * parent content document, normalises each into an {@link ITimelineEntry}, and
 * merges them newest-first. Permission filtering lives in TimelineResolver,
 * which decides the `ITimelineFetch` set passed here.
 */
class TimelineService {
    private static instance: TimelineService;

    public static getInstance(): TimelineService {
        if (!TimelineService.instance) {
            TimelineService.instance = new TimelineService();
        }
        return TimelineService.instance;
    }

    public async getTimeline(parentHid: string, fetch: ITimelineFetch): Promise<ITimelinePage> {
        const entries: ITimelineEntry[] = [];
        const pageSize = fetch.pageSize && fetch.pageSize > 0 ? fetch.pageSize : DEFAULT_PAGE_SIZE;
        const before = fetch.before;
        const cap = <T>(arr: T[]): T[] => fetch.limitPerSource && fetch.limitPerSource > 0 ? arr.slice(0, fetch.limitPerSource) : arr;

        // Built-in sources are scoped by their `parent` field; the cursor pages by
        // createdAt (a Date, so compare against a Date, not the ISO string).
        const parentFilter: Record<string, unknown> = { parent: { $eq: parentHid } };
        const builtinFilter = before ? { ...parentFilter, createdAt: { $lt: new Date(before) } } : parentFilter;

        if (fetch.versions) {
            const versions = cap(await VersionService.getInstance().list(builtinFilter as IFilter["fields"]));
            for (const v of versions) {
                const data = fetch.projectVersion ? fetch.projectVersion(v as IValuesEntry) : v as IValuesEntry;
                entries.push({ source: "version", hid: String(v._hid ?? ""), ts: toIso(v.createdAt), data });
            }
        }

        if (fetch.comments) {
            const comments = cap(await CommentService.getInstance().list(builtinFilter as IFilter["fields"]));
            for (const c of comments) {
                entries.push({ source: "comment", hid: String(c._hid ?? ""), ts: toIso(c.createdAt), data: c as IValuesEntry });
            }
        }

        for (const plugin of fetch.plugins) {
            // A source with a hard `limit` may only ever show its newest `limit`
            // records, so it is fetched WITHOUT the page cursor (the global cursor
            // filter below paginates within that capped set). A source without a
            // limit pages efficiently: the cursor goes into the query.
            const query = this._pluginQuery(parentHid, plugin, fetch, (before && !plugin.limit) ? before : undefined);
            if (!query) { continue; }
            const { bundleName, entityName, pluginSchema, filter, access } = query;
            const perSourceLimit = plugin.limit && plugin.limit > 0 ? plugin.limit : pageSize;
            const result = await ContentService.getInstance().get(bundleName, entityName, {
                filter,
                sort: { [plugin.datetimeField]: -1 },
                limit: perSourceLimit,
            });
            for (const doc of cap(result.data)) {
                // A plug-in source can be any entity, an api key or a device session included:
                // its entries go out without credentials (fields flagged `sensitive`).
                const stripped = stripSensitive(pluginSchema, doc.cloneValues()) as IValuesEntry;
                // Then the caller's view of the row: a row they may not read is left out.
                const v = access ? access.project(stripped) : stripped;
                if (!v) { continue; }
                // The entry is placed by the row's datetime field: hidden from the caller, the entry is too.
                const ts = toIso(v[plugin.datetimeField]);
                if (!ts && toIso(stripped[plugin.datetimeField])) { continue; }
                entries.push({
                    source: String(plugin.entity),
                    hid: String(v._hid ?? ""),
                    ts,
                    data: v,
                });
            }
        }

        // Apply the cursor to the merged set (a no-op for cursor-fetched sources;
        // it paginates the limit-capped ones fetched without it), newest first,
        // then take one page. A full page implies another (older) page may exist.
        const visible = before ? entries.filter(e => e.ts && e.ts < before) : entries;
        const sorted = visible.sort((a, b) => b.ts.localeCompare(a.ts));
        const page = sorted.slice(0, pageSize);
        const hasMore = page.length >= pageSize;
        const nextBefore = page.length > 0 ? page[page.length - 1].ts : undefined;
        return { entries: page, nextBefore, hasMore };
    }

    /**
     * The number of events of a timeline for a parent record, without loading them: per enabled
     * source the total of the query the feed runs (no page cursor). A plug-in source with a hard
     * `limit` contributes at most that limit, as the feed never shows more of it.
     *
     * Known limit: the per-row projection (`pluginAccess.project`, `projectVersion`) is not
     * applied. A row the caller may not see beyond the query scope still counts, so the number can
     * be slightly higher than the entries the feed shows.
     */
    public async countTimeline(parentHid: string, fetch: ITimelineFetch): Promise<number> {
        const parentFilter = { parent: { $eq: parentHid } } as IFilter["fields"];
        const counts: Promise<number>[] = [];

        if (fetch.versions) { counts.push(VersionService.getInstance().count(parentFilter)); }
        if (fetch.comments) { counts.push(CommentService.getInstance().count(parentFilter)); }

        for (const plugin of fetch.plugins) {
            const query = this._pluginQuery(parentHid, plugin, fetch);
            if (!query) { continue; }
            const limit = plugin.limit && plugin.limit > 0 ? plugin.limit : undefined;
            counts.push(
                ContentService.getInstance()
                    .getHids(query.bundleName, query.entityName, { limit: 1, filter: query.filter })
                    .then(result => limit === undefined ? result.length : Math.min(result.length, limit)),
            );
        }

        const totals = await Promise.all(counts);
        return totals.reduce((sum, total) => sum + total, 0);
    }

    /**
     * The query of one plug-in source for a parent record, shared by the feed and the count: the
     * parent link, the source's configured filter and the caller's scope, plus the page cursor when
     * `before` is given. Undefined for a source that cannot be queried (incomplete, unknown entity).
     */
    private _pluginQuery(parentHid: string, plugin: ITimelineSource, fetch: ITimelineFetch, before?: string) {
        // Skip incomplete plug-in sources (e.g. mid-configuration) — a missing
        // parentReferenceField/datetimeField would otherwise build a broken query.
        if (!plugin.entity || !plugin.parentReferenceField || !plugin.datetimeField) { return undefined; }
        const entity = EntityService.getInstance().getEntityById(String(plugin.entity));
        if (!entity) { return undefined; }
        const bundleName = BundleService.getInstance().getBundleById(String(entity.bundle)).name;
        // Plug-ins reference the parent via their configured parentReferenceField,
        // optionally AND-ed with a per-source filter (JSON IFilter). A malformed
        // filter is ignored (parent link still applies) rather than breaking the feed.
        let configuredFields: Record<string, unknown> = {};
        if (plugin.filter) {
            try {
                const parsed = JSON.parse(plugin.filter) as { fields?: Record<string, unknown> };
                configuredFields = parsed?.fields ?? {};
            } catch {
                configuredFields = {};
            }
        }
        const cursorField = before ? { [plugin.datetimeField]: { $lt: before } } : {};
        const pluginSchema = ContentService.getInstance().getContentSchemaByName(bundleName, entity.name);
        const access = fetch.pluginAccess?.[String(plugin.entity)];
        const sourceFields = { [plugin.parentReferenceField]: { $eq: parentHid }, ...configuredFields, ...cursorField };
        // The caller's scope narrows the source as a whole (`$and`): merged key by key, an owner
        // condition on the parent reference field would replace the parent condition.
        const fields = access && Object.keys(access.scope).length > 0 ? { $and: [sourceFields, access.scope] } : sourceFields;
        // buildResolved so a configured filter value may be a herp-expression
        // (e.g. `{{date(now-5y)}}`), resolved before the filter schema validates it.
        const filter = FilterService.getInstance().buildResolved(pluginSchema, { _hid: "", fields });
        return { bundleName, entityName: entity.name, pluginSchema, filter, access };
    }
}

export default TimelineService;
