import type { ITimelineEntry } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isValidHid } from "../../utils/helper";
import { useFormInitialValues } from "../forms/formContext/hooks";

export interface ITimelineFeedResponse {
    data: ITimelineEntry[];
    length: number;
}

/**
 * Fetches the aggregated feed of a timeline (by config hid). The parent content
 * is read from the surrounding form context (the open record). What the feed
 * shows lives in the timeline config; the backend aggregator builds the
 * per-source filters from it — the client passes no filter, only the two
 * identifiers (timeline + parent). Returns the react-query result.
 */
export function useTimeline(timelineId: string, enabled = true) {
    const { _hid } = useFormInitialValues();
    const parentHid = getHid(_hid) || String(_hid ?? "");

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
