import type { ITimelineEntry } from "herp-types";
import Axios from "axios";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { Config } from "../../Config";
import { isHidOrTempId } from "../../utils/helper";
import { useDataContextById } from "../../app/dataContext/DataContext";
import useSystemEvents from "../../utils/socket/useSystemEvents";

/**
 * @file Hooks of the timeline. They read the hid of the record that hosts a timeline, load the
 * feed of a timeline page by page and the number of its events (the count of a sidebar rail
 * section).
 */

export interface ITimelineFeedResponse {
    data: ITimelineEntry[];
    length: number;
    /** ISO cursor to pass as `before` for the next (older) page; absent at the end. */
    nextBefore?: string;
    /** Whether an older page may exist. */
    hasMore: boolean;
}

/**
 * Hid of the record hosting the timeline — the open content of the tab, which
 * the tab publishes into the data context as `contentId` for both Forms (edit)
 * and Displays alike. This is context-agnostic, so a timeline element renders
 * the same whether placed in a Form, a Dashboard, or a Display (none of which
 * the timeline needs to know about). Empty for a create-form (no record yet).
 *
 * Reads the innermost `contentId`, so a sidebar / embedded context with its own
 * selected record drives the timeline shown there.
 */
export function useHostRecordHid(): string {
    return useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId ?? "";
}

/**
 * Fetches the aggregated feed of a timeline (by config hid), page by page. The
 * parent content is the host record (form or display). What the feed shows lives
 * in the timeline config; the backend aggregator builds the per-source filters
 * from it — the client passes only the two identifiers plus a `before` cursor to
 * load older entries.
 *
 * Uses an infinite query so "load older" appends the next (older) page while a
 * refetch (live update) refreshes every loaded page — the newest page picks up
 * new entries, the older pages stay put.
 */
export function useTimeline(timelineId: string, enabled = true) {
    const parentHid = useHostRecordHid();
    const active = enabled && isHidOrTempId(timelineId) && isHidOrTempId(parentHid);
    const base = `/timelines/${timelineId}/feed/${parentHid}`;

    return useInfiniteQuery<ITimelineFeedResponse, Error, ITimelineFeedResponse, string[]>({
        queryKey: [base],
        queryFn: async ({ pageParam }) => {
            const before = pageParam as string | undefined;
            const url = `${Config.backend_uri}${base}`
                + (before ? `?before=${encodeURIComponent(before)}` : "");
            const res = await Axios.get<ITimelineFeedResponse>(url);
            return res.data;
        },
        getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.nextBefore : undefined),
        enabled: active,
        // The timeline unmounts during navigation (e.g. opening a create-form via
        // an action, then "save & back"). Refetch on every mount so the feed
        // reflects records created while it was away; the per-source listeners
        // (LayoutTimeline) cover live updates while it stays mounted.
        refetchOnMount: "always",
    });
}

/** Query key of a timeline's event count for one record (also invalidated by the feed, see LayoutTimeline). */
export function timelineCountKey(timelineId: string, parentHid: string): string[] {
    return [`/timelines/${timelineId}/count/${parentHid}`];
}

/**
 * The number of events of the given timelines for the host record, summed: what a sidebar rail
 * section shows as its count while its feed is not loaded (collapsed rail, closed section).
 * `undefined` without a host record, without timelines and until every count is known. Refetched
 * when the host record changes or a comment fires the timeline's refresh signal; a mounted feed
 * invalidates it with every update of its own.
 */
export function useTimelineCount(timelineIds: ReadonlyArray<string>): number | undefined {
    const parentHid = useHostRecordHid();
    const ids = isHidOrTempId(parentHid) ? timelineIds.filter((id) => isHidOrTempId(id)) : [];
    const results = useQueries({
        queries: ids.map((id) => ({
            queryKey: timelineCountKey(id, parentHid),
            queryFn: async () => {
                const res = await Axios.get<{ count: number }>(`${Config.backend_uri}/timelines/${id}/count/${parentHid}`);
                return res.data.count;
            },
            refetchOnMount: "always" as const,
            retry: false,
        })),
    });
    const refetchAll = () => { for (const result of results) result.refetch(); };
    useSystemEvents(["content"], ["create", "update", "delete"], (event) => {
        if (event.payload?.content === parentHid) refetchAll();
    });
    useSystemEvents(["timeline"], ["refresh"], (event) => {
        if (event.payload?.content === parentHid) refetchAll();
    });
    if (ids.length === 0) return undefined;
    let sum = 0;
    for (const result of results) {
        if (typeof result.data !== "number") return undefined;
        sum += result.data;
    }
    return sum;
}
