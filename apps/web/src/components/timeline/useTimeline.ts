import type { ITimelineEntry } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { isValidHid } from "../../utils/helper";
import { useDataContextById } from "../../app/dataContext/DataContext";

export interface ITimelineFeedResponse {
    data: ITimelineEntry[];
    length: number;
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
 * Fetches the aggregated feed of a timeline (by config hid). The parent content
 * is the host record (form or display). What the feed shows lives in the
 * timeline config; the backend aggregator builds the per-source filters from
 * it — the client passes no filter, only the two identifiers (timeline +
 * parent). Returns the react-query result.
 */
export function useTimeline(timelineId: string, enabled = true) {
    const parentHid = useHostRecordHid();

    return useConfiguration<ITimelineFeedResponse>(
        enabled && isValidHid(timelineId) && isValidHid(parentHid)
            ? `/timelines/${timelineId}/feed/${parentHid}`
            : undefined,
        // The timeline unmounts during navigation (e.g. opening a create-form via
        // an action, then "save & back"). Refetch on every mount so the feed
        // reflects records created while it was away; the per-source listeners
        // (LayoutTimeline) cover live updates while it stays mounted.
        { refetchOnMount: "always" },
    );
}
