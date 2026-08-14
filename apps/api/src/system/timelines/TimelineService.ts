import type { ITimelineEntry, ITimelinePage, ITimelineSource, IValues as IValuesEntry } from "herp-types";
import type { IFilter } from "../filters/Filter.js";
import VersionService from "../versions/VersionService.js";
import CommentService from "../comments/CommentService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import FilterService from "../filters/FilterService.js";

/** Which sources to aggregate (already permission-filtered by the resolver). */
export interface ITimelineFetch {
    versions: boolean;
    comments: boolean;
    plugins: ITimelineSource[];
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
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "string") return value;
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
                entries.push({ source: "version", hid: String(v._hid ?? ""), ts: toIso(v.createdAt), data: v as IValuesEntry });
            }
        }

        if (fetch.comments) {
            const comments = cap(await CommentService.getInstance().list(builtinFilter as IFilter["fields"]));
            for (const c of comments) {
                entries.push({ source: "comment", hid: String(c._hid ?? ""), ts: toIso(c.createdAt), data: c as IValuesEntry });
            }
        }

        for (const plugin of fetch.plugins) {
            // Skip incomplete plug-in sources (e.g. mid-configuration) — a missing
            // parentReferenceField/datetimeField would otherwise build a broken query.
            if (!plugin.entity || !plugin.parentReferenceField || !plugin.datetimeField) continue;
            const entity = EntityService.getInstance().getEntityById(String(plugin.entity));
            if (!entity) continue;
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
            // A source with a hard `limit` may only ever show its newest `limit`
            // records, so it is fetched WITHOUT the page cursor (the global cursor
            // filter below paginates within that capped set). A source without a
            // limit pages efficiently: the cursor goes into the query.
            const cursorField = (before && !plugin.limit) ? { [plugin.datetimeField]: { $lt: before } } : {};
            const pluginSchema = ContentService.getInstance().getContentSchemaByName(bundleName, entity.name);
            // buildResolved so a configured filter value may be a herp-expression
            // (e.g. `{{date(now-5y)}}`), resolved before the filter schema validates it.
            const filter = FilterService.getInstance().buildResolved(pluginSchema, {
                _hid: "", fields: { [plugin.parentReferenceField]: { $eq: parentHid }, ...configuredFields, ...cursorField },
            });
            const perSourceLimit = plugin.limit && plugin.limit > 0 ? plugin.limit : pageSize;
            const result = await ContentService.getInstance().get(bundleName, entity.name, {
                filter,
                sort: { [plugin.datetimeField]: -1 },
                limit: perSourceLimit,
            });
            for (const doc of cap(result.data)) {
                const v = doc.cloneValues();
                entries.push({
                    source: String(plugin.entity),
                    hid: String(v._hid ?? ""),
                    ts: toIso(v[plugin.datetimeField]),
                    data: v as IValuesEntry,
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
}

export default TimelineService;
