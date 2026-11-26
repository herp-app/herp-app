import type { IValues } from "herp-types";
import { addDays, assertTimeZone, daysBetween, dayBounds, occurrencesInWindow, toLocal, type DateRangeValue, type Day } from "herp-times";
import { getHid } from "../../../utils/helper";
import type { IWindowRange } from "../window/windowChunks";
import type { ICalendarFieldsTime, ICalendarOccurrence, ICalendarRangeTime, ICalendarTime } from "./calendarTypes";

/**
 * @file The occurrences of a calendar: one entry per record that overlaps the shown window. A
 * dateRange record goes through occurrencesInWindow of herp-times and keeps its own zone. A record
 * with single date fields gets its end from the end field or from the default duration. A date
 * start marked all day lies on its local day in the display zone (decision 5b). Its end at the start
 * of a day (found by the moment, also when a zone skips midnight) is the exclusive end day. A
 * dateOnly start is always all day, and a dateOnly end is the last day (decision 5a). A record with
 * an empty or unreadable start is left out without an error. The display zone is always a
 * parameter. No React here.
 */

const MINUTE_MS = 60 * 1000;

/** A stored dateOnly value, "YYYY-MM-DD" maybe followed by a time. */
const DATE_ONLY_VALUE = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

/** The parts of an occurrence that come from the time of a record. */
type ITimePart = Pick<ICalendarOccurrence, "start" | "end" | "startLocal" | "endLocal" | "allDay" | "timeZone">;

/** The moment of a stored date value, a Date or ISO text with Z or an offset. Undefined when it can not be read. */
function instantOf(value: unknown, zone: string): Date | undefined {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? undefined : value;
    }
    if (typeof value !== "string" || value === "") return undefined;
    try {
        // toLocal only takes strict ISO text with an offset, text without one would be read in the process zone
        toLocal(value, zone);
        return new Date(value);
    } catch {
        return undefined;
    }
}

/** The day of a stored dateOnly value. Undefined when it can not be read. */
function dayOf(value: unknown): Day | undefined {
    if (typeof value !== "string") return undefined;
    const day = DATE_ONLY_VALUE.exec(value)?.[1];
    if (!day) return undefined;
    try {
        // addDays checks that the day exists
        return addDays(day, 0);
    } catch {
        return undefined;
    }
}

/** The local day of a moment in the zone. */
function localDayOf(moment: Date, zone: string): Day {
    return toLocal(moment, zone).slice(0, 10);
}

/** The all-day part from the first day to the day after the last day, with the day starts in the display zone as moments. */
function allDayPart(firstDay: Day, endDay: Day, zone: string): ITimePart {
    // an all-day entry has at least one day
    const end = daysBetween(firstDay, endDay) > 0 ? endDay : addDays(firstDay, 1);
    return { start: dayBounds(firstDay, zone).start, end: dayBounds(end, zone).start, startLocal: firstDay, endLocal: end, allDay: true };
}

/** The time of a dateRange record, or undefined when the value is no dateRange or lies outside the window. */
function rangePartOf(record: IValues, time: ICalendarRangeTime, window: IWindowRange, zone: string): ITimePart | undefined {
    const value = record[time.key];
    if (!value || typeof value !== "object" || typeof (value as DateRangeValue).startLocal !== "string") return undefined;
    const rangeValue = value as DateRangeValue;
    const [occurrence] = occurrencesInWindow(rangeValue, window, zone);
    if (!occurrence) return undefined;
    const ownZone = !occurrence.allDay && typeof rangeValue.timeZone === "string" && rangeValue.timeZone !== zone ? rangeValue.timeZone : undefined;
    return {
        start: occurrence.start,
        end: occurrence.end,
        startLocal: occurrence.startLocal,
        endLocal: occurrence.endLocal,
        allDay: occurrence.allDay,
        ...(ownZone ? { timeZone: ownZone } : {}),
    };
}

/** The time of a record with a dateOnly start. Always all day, the end is the last day. */
function dayStartPartOf(record: IValues, time: ICalendarFieldsTime, zone: string): ITimePart | undefined {
    const firstDay = dayOf(record[time.startKey]);
    if (!firstDay) return undefined;
    let lastDay: Day | undefined;
    if (time.endKey) {
        const endValue = record[time.endKey];
        if (time.endType === "date") {
            const end = instantOf(endValue, zone);
            lastDay = end ? localDayOf(end, zone) : undefined;
        } else {
            lastDay = dayOf(endValue);
        }
    }
    // no end or an end before the start gives one day
    const endDay = lastDay && daysBetween(firstDay, lastDay) >= 0 ? addDays(lastDay, 1) : addDays(firstDay, 1);
    return allDayPart(firstDay, endDay, zone);
}

/** The end moment of a record with a date start: the end field, or the start plus the default duration. */
function dateEndOf(record: IValues, time: ICalendarFieldsTime, start: Date, zone: string): Date {
    let end: Date | undefined;
    if (time.endKey) {
        const endValue = record[time.endKey];
        if (time.endType === "dateOnly") {
            // a dateOnly end is the last day, so the entry ends where the day after starts
            const lastDay = dayOf(endValue);
            end = lastDay ? dayBounds(addDays(lastDay, 1), zone).start : undefined;
        } else {
            end = instantOf(endValue, zone);
        }
    }
    if (end && end.getTime() >= start.getTime()) return end;
    return new Date(start.getTime() + time.defaultDuration * MINUTE_MS);
}

/** The time of a record with a date start, timed or all day. */
function dateStartPartOf(record: IValues, time: ICalendarFieldsTime, zone: string): ITimePart | undefined {
    const start = instantOf(record[time.startKey], zone);
    if (!start) return undefined;
    const end = dateEndOf(record, time, start, zone);
    if (time.allDayKey && record[time.allDayKey] === true) {
        const endDay = localDayOf(end, zone);
        // an end at the start of a day is the exclusive day itself, any later time ends on the day after.
        // Compare moments, not the local text: in a zone that skips midnight a day starts at 01:00.
        const atDayStart = dayBounds(endDay, zone).start.getTime() === end.getTime();
        return allDayPart(localDayOf(start, zone), atDayStart ? endDay : addDays(endDay, 1), zone);
    }
    return { start, end, startLocal: toLocal(start, zone), endLocal: toLocal(end, zone), allDay: false };
}

/** True when the entry overlaps the window. A zero length entry counts when it lies in the window. */
function overlaps(part: ITimePart, window: IWindowRange): boolean {
    const start = part.start.getTime();
    const end = part.end.getTime();
    if (start === end) {
        return window.start.getTime() <= start && start < window.end.getTime();
    }
    return start < window.end.getTime() && end > window.start.getTime();
}

/** The time of a record in the window, or undefined when it has none there. */
function timePartOf(record: IValues, time: ICalendarTime, window: IWindowRange, zone: string): ITimePart | undefined {
    if (time.kind === "range") return rangePartOf(record, time, window, zone);
    const part = time.startType === "dateOnly" ? dayStartPartOf(record, time, zone) : dateStartPartOf(record, time, zone);
    return part && overlaps(part, window) ? part : undefined;
}

/** Start rising, on the same start the longer entry first, then by id so the order is stable. */
function compareOccurrences(a: ICalendarOccurrence, b: ICalendarOccurrence): number {
    return a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * One occurrence per record that overlaps the window, sorted by start and the longer first. The
 * local texts are in the display zone. A record that matches the background filter (its hid is in
 * backgroundHids) is marked as background. A record without a hid or without a readable start is
 * left out. Throws only on an invalid display zone or window.
 */
export function occurrencesOf(
    records: IValues[],
    time: ICalendarTime,
    window: IWindowRange,
    displayZone: string,
    backgroundHids?: ReadonlySet<string>,
): ICalendarOccurrence[] {
    // a bad zone must not look like a calendar without entries, the read helpers below swallow errors
    assertTimeZone(displayZone);
    if (Number.isNaN(window.start.getTime()) || Number.isNaN(window.end.getTime())) {
        throw new RangeError("calendar: invalid window, expected a start and an end as valid Date");
    }
    const occurrences: ICalendarOccurrence[] = [];
    for (const record of records) {
        const hid = getHid(record._hid);
        if (!hid) continue;
        const part = timePartOf(record, time, window, displayZone);
        if (!part) continue;
        occurrences.push({ id: hid, hid, record, ...part, background: backgroundHids?.has(hid) ?? false });
    }
    return occurrences.sort(compareOccurrences);
}
