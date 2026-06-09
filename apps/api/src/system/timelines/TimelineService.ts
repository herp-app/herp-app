import type { ITimelineEntry, ITimelineSource } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import VersionService from "../versions/VersionService.js";
import CommentService from "../comments/CommentService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";

/** Which sources to aggregate (already permission-filtered by the resolver). */
export interface ITimelineFetch {
    versions: boolean;
    comments: boolean;
    plugins: ITimelineSource[];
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

        if (fetch.versions) {
            const versions = await VersionService.getInstance().getHistory(parentHid);
            for (const v of versions) {
                entries.push({ source: "version", hid: String(v._hid ?? ""), ts: toIso(v.createdAt), data: v as IValues });
            }
        }

        if (fetch.comments) {
            const comments = await CommentService.getInstance().getForParent(parentHid);
            for (const c of comments) {
                entries.push({ source: "comment", hid: String(c._hid ?? ""), ts: toIso(c.createdAt), data: c as IValues });
            }
        }

        for (const plugin of fetch.plugins) {
            const entity = EntityService.getInstance().getEntityById(String(plugin.entity));
            if (!entity) continue;
            const bundleName = BundleService.getInstance().getBundleById(String(entity.bundle)).name;
            const result = await ContentService.getInstance().get(bundleName, entity.name, {
                filter: { _hid: "", fields: { [plugin.parentReferenceField]: parentHid } } as never,
                sort: { [plugin.datetimeField]: -1 },
            });
            for (const doc of result.data) {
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
