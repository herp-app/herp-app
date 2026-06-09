import type { ITimelineEntry } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { isValidHid } from "../../utils/helper";

export interface ITimelineFeedResponse {
    data: ITimelineEntry[];
    length: number;
}

/**
 * Fetches the aggregated timeline feed for a content document. Returns the
 * react-query result so callers get `data`, `isLoading`, and `refetch`
 * (used after posting a comment to refresh immediately).
 */
export function useTimeline(parentHid: string) {
    return useConfiguration<ITimelineFeedResponse>(
        isValidHid(parentHid) ? `/timeline/${parentHid}` : undefined,
    );
}
