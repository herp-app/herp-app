import type { ICalendarPlacedSegment, ICalendarSegment } from "./calendarTypes";

/**
 * @file The overlap layout of the timed entries of one day in the week and day grid (plan 5.4).
 * Segments that overlap directly or through others form a cluster. Each segment takes the first
 * free column of its cluster, and it grows to the right over columns that no overlapping segment
 * uses. Short entries count with their visual height (at least minMinutes), so two boxes never lie
 * on top of each other. Background segments do not come here: the component filters them out
 * before, because they lie as a band behind the others and take no column. Only wall minutes of
 * one day go in, so no zone is needed. No React here.
 */

/** The visual minimum height of an entry in minutes. */
export const CALENDAR_MIN_SEGMENT_MINUTES = 20;

/** The end of the box as it is drawn: a short entry is at least minMinutes high. */
function visualEnd(segment: ICalendarSegment, minMinutes: number): number {
    return Math.max(segment.endMinute, segment.startMinute + minMinutes);
}

/** Earlier start first, the longer one first on the same start, then the id for a stable order. */
function compareSegments(left: ICalendarSegment, right: ICalendarSegment): number {
    if (left.startMinute !== right.startMinute) return left.startMinute - right.startMinute;
    if (left.endMinute !== right.endMinute) return right.endMinute - left.endMinute;
    const leftId = left.occurrence.id;
    const rightId = right.occurrence.id;
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

/** A segment while it is placed, with its visual end. */
interface IWorkSegment {
    segment: ICalendarSegment;
    end: number;
    column: number;
}

/** True when the two boxes share some time. Boxes that only touch do not overlap. */
function overlaps(left: IWorkSegment, right: IWorkSegment): boolean {
    return left.segment.startMinute < right.end && right.segment.startMinute < left.end;
}

/** Places the segments of one cluster: column, column count and span. */
function placeCluster(cluster: Array<IWorkSegment>): Array<ICalendarPlacedSegment> {
    const placed: Array<IWorkSegment> = [];
    let columns = 0;
    for (const entry of cluster) {
        let column = 0;
        while (placed.some((other) => other.column === column && overlaps(other, entry))) column++;
        entry.column = column;
        columns = Math.max(columns, column + 1);
        placed.push(entry);
    }
    return cluster.map((entry) => {
        let span = 1;
        while (
            entry.column + span < columns &&
            !cluster.some((other) => other.column === entry.column + span && overlaps(other, entry))
        ) {
            span++;
        }
        return { ...entry.segment, column: entry.column, columns, span };
    });
}

/**
 * The place of each timed segment of ONE day among the others, in the order start, then the
 * longer one, then the id. For the overlap a segment ends at max(endMinute, startMinute +
 * minMinutes). Do not pass background segments, they take no column.
 */
export function placeSegments(segments: Array<ICalendarSegment>, minMinutes: number = CALENDAR_MIN_SEGMENT_MINUTES): Array<ICalendarPlacedSegment> {
    const sorted = [...segments].sort(compareSegments);
    const result: Array<ICalendarPlacedSegment> = [];
    let cluster: Array<IWorkSegment> = [];
    let clusterEnd = Number.NEGATIVE_INFINITY;
    for (const segment of sorted) {
        const entry: IWorkSegment = { segment, end: visualEnd(segment, minMinutes), column: 0 };
        // sorted by start, so a segment that starts at or after the end of the cluster opens a new one
        if (cluster.length > 0 && segment.startMinute >= clusterEnd) {
            result.push(...placeCluster(cluster));
            cluster = [];
            clusterEnd = Number.NEGATIVE_INFINITY;
        }
        cluster.push(entry);
        clusterEnd = Math.max(clusterEnd, entry.end);
    }
    if (cluster.length > 0) result.push(...placeCluster(cluster));
    return result;
}
