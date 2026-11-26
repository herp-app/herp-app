import type { IValues } from "herp-types";
import { getHid } from "../../../utils/helper";

/**
 * @file The chunks a time window loads in. Planner and calendar have no pager. They load records by
 * time, one UTC month per request, for a window of at most 24 months. A month with too many records
 * is cut in halves, down to single days. A month asks the api for one day more on both sides, a cut
 * inside the month does not. So the first and the last day of a month count two days against the
 * limit. This module only does the date math, it has no React. It uses only UTC methods, so the zone
 * of the computer never changes a chunk.
 */

/** A time range. The end is not part of the range. */
export interface IWindowRange {
    start: Date;
    end: Date;
}

/** A range that loads with one request. The same range always gets the same key. */
export interface IWindowChunk extends IWindowRange {
    key: string;
}

/** The most records one chunk request returns. The api caps every list at this number. */
export const WINDOW_CHUNK_LIMIT = 500;

/**
 * The most UTC months a window may touch. A longer window loads nothing, so a wrong or open window
 * can not send thousands of requests at once.
 */
export const WINDOW_MONTH_LIMIT = 24;

const DAY_MS = 24 * 60 * 60 * 1000;

function chunkOf(start: Date, end: Date): IWindowChunk {
    return { start, end, key: `${start.toISOString()}/${end.toISOString()}` };
}

/** The first moment of the UTC month that is `offset` months after the month of `date`. */
function monthStartOf(date: Date, offset = 0): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
}

/** The UTC midnight at or before `time`. */
function dayStartOf(time: number): number {
    return Math.floor(time / DAY_MS) * DAY_MS;
}

/** The months since year 0 of a moment, in UTC. */
function monthNumberOf(time: number): number {
    const date = new Date(time);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/**
 * True when the window touches more UTC months than WINDOW_MONTH_LIMIT. The end is not part of the
 * window, so a window that ends on a month border does not touch the next month.
 */
export function isWindowTooLong(window: IWindowRange): boolean {
    const months = monthNumberOf(window.end.getTime() - 1) - monthNumberOf(window.start.getTime()) + 1;
    return months > WINDOW_MONTH_LIMIT;
}

/**
 * The UTC months that touch the window, in order. An empty window touches nothing, and a window
 * over WINDOW_MONTH_LIMIT months gives nothing as well.
 */
export function monthChunksOf(window: IWindowRange): IWindowChunk[] {
    if (window.start.getTime() >= window.end.getTime()) return [];
    if (isWindowTooLong(window)) return [];
    const chunks: IWindowChunk[] = [];
    let start = monthStartOf(window.start);
    while (start.getTime() < window.end.getTime()) {
        const end = monthStartOf(start, 1);
        chunks.push(chunkOf(start, end));
        start = end;
    }
    return chunks;
}

/** The month before the first chunk and the month after the last chunk. */
export function neighbourChunksOf(chunks: ReadonlyArray<IWindowRange>): IWindowChunk[] {
    if (chunks.length === 0) return [];
    const first = Math.min(...chunks.map((chunk) => chunk.start.getTime()));
    const last = Math.max(...chunks.map((chunk) => chunk.end.getTime()));
    const before = monthStartOf(new Date(first), -1);
    const after = monthStartOf(new Date(last - 1), 1);
    return [
        chunkOf(before, monthStartOf(before, 1)),
        chunkOf(after, monthStartOf(after, 1)),
    ];
}

/**
 * Cuts a chunk in two halves at the UTC day border in its middle. With an odd number of days the
 * second half gets the extra day. A chunk that starts at UTC midnight and is one day or shorter is
 * not cut and gives undefined. The hook only makes such chunks. A chunk that does not start at
 * midnight is cut at the first midnight inside it when its middle lies in its first day, and a
 * chunk with no midnight inside it is not cut.
 */
export function halveChunk(chunk: IWindowRange): [IWindowChunk, IWindowChunk] | undefined {
    const start = chunk.start.getTime();
    const end = chunk.end.getTime();
    let cut = dayStartOf(start + (end - start) / 2);
    // A chunk that does not start at midnight can have its middle in its first day.
    if (cut <= start) cut = dayStartOf(start) + DAY_MS;
    if (cut >= end) return undefined;
    return [chunkOf(chunk.start, new Date(cut)), chunkOf(new Date(cut), chunk.end)];
}

/**
 * The chunks to load. A chunk whose key is in `splitKeys` is replaced by its halves, and a half whose
 * key is in `splitKeys` is replaced again. A chunk of one day stays as it is.
 */
export function leafChunksOf(chunks: ReadonlyArray<IWindowChunk>, splitKeys: ReadonlySet<string>): IWindowChunk[] {
    const leaves: IWindowChunk[] = [];
    for (const chunk of chunks) {
        const halves = splitKeys.has(chunk.key) ? halveChunk(chunk) : undefined;
        if (halves) leaves.push(...leafChunksOf(halves, splitKeys));
        else leaves.push(chunk);
    }
    return leaves;
}

/** True for UTC midnight on the first day of a month. A cut inside a month never falls on it. */
function isMonthStart(date: Date): boolean {
    return date.getTime() === monthStartOf(date).getTime();
}

/**
 * The range a chunk asks the api for. A border on a month start gets one day more, because an
 * all-day entry is stored as UTC midnight and can belong to the day before or after in the zone of
 * the view. A cut inside a month gets no extra day, because the chunk on the other side of the cut
 * loads that day anyway. So a day inside a month counts only its own records against the limit. The
 * first and the last day of a month keep the extra day when they are cut down to one day, so they
 * count two days against the limit (decided in plan 2.2).
 */
export function loadRangeOf(chunk: IWindowRange): IWindowRange {
    return {
        start: new Date(chunk.start.getTime() - (isMonthStart(chunk.start) ? DAY_MS : 0)),
        end: new Date(chunk.end.getTime() + (isMonthStart(chunk.end) ? DAY_MS : 0)),
    };
}

/**
 * Puts the records of several chunks into one list. A long entry or a series sits in more than one
 * chunk, but it is in the list only once (by `_hid`). The first copy wins, the order stays. A record
 * without a hid can not be known again, so every copy of it stays.
 */
export function mergeChunkRecords<R extends IValues>(lists: ReadonlyArray<ReadonlyArray<R> | undefined>): R[] {
    const seen = new Set<string>();
    const records: R[] = [];
    for (const list of lists) {
        for (const record of list ?? []) {
            const hid = getHid(record._hid);
            if (!hid) {
                records.push(record);
                continue;
            }
            if (seen.has(hid)) continue;
            seen.add(hid);
            records.push(record);
        }
    }
    return records;
}
