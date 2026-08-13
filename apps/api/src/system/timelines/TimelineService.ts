import type { ITimelineEntry, ITimelineSource } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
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
}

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

    public async getTimeline(parentHid: string, fetch: ITimelineFetch): Promise<ITimelineEntry[]> {
        const entries: ITimelineEntry[] = [];
        const cap = <T>(arr: T[]): T[] => fetch.limitPerSource && fetch.limitPerSource > 0 ? arr.slice(0, fetch.limitPerSource) : arr;

        // Built-in sources are scoped by their `parent` field.
        const parentFilter = { parent: { $eq: parentHid } };

        if (fetch.versions) {
            const versions = cap(await VersionService.getInstance().list(parentFilter));
            for (const v of versions) {
                entries.push({ source: "version", hid: String(v._hid ?? ""), ts: toIso(v.createdAt), data: v as IValues });
            }
        }

        if (fetch.comments) {
            const comments = cap(await CommentService.getInstance().list(parentFilter));
            for (const c of comments) {
                entries.push({ source: "comment", hid: String(c._hid ?? ""), ts: toIso(c.createdAt), data: c as IValues });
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
            const pluginSchema = ContentService.getInstance().getContentSchemaByName(bundleName, entity.name);
            // buildResolved so a configured filter value may be a herp-expression
            // (e.g. `{{date(now-5y)}}`), resolved before the filter schema validates it.
            const filter = FilterService.getInstance().buildResolved(pluginSchema, {
                _hid: "", fields: { [plugin.parentReferenceField]: { $eq: parentHid }, ...configuredFields },
            });
            const result = await ContentService.getInstance().get(bundleName, entity.name, {
                filter,
                sort: { [plugin.datetimeField]: -1 },
                ...(plugin.limit && plugin.limit > 0 ? { limit: plugin.limit } : {}),
            });
            for (const doc of cap(result.data)) {
                const v = doc.cloneValues();
                entries.push({
                    source: String(plugin.entity),
                    hid: String(v._hid ?? ""),
                    ts: toIso(v[plugin.datetimeField]),
                    data: v,
                });
            }
        }

        // Newest first. ISO strings sort lexicographically by time.
        return entries.sort((a, b) => b.ts.localeCompare(a.ts));
    }
}

export default TimelineService;
