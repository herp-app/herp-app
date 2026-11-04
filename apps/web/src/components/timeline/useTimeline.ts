import type { ITimelineEntry } from "herp-types";
import Axios from "axios";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Config } from "../../Config";
import { isHidOrTempId } from "../../utils/helper";
import { useDataContextById } from "../../app/dataContext/DataContext";

/**
 * @file Hooks of the timeline. They read the hid of the record that hosts a timeline and load the
 * feed of a timeline page by page.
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
