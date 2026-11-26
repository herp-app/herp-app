import type { IDateRangeValue } from "herp-types";
import {
    addDays,
    addLocalSeconds,
    formatRangeInZone,
    localSecondsBetween,
    validateDateRange,
    daysBetween,
    type DateRangeProblem,
} from "herp-times";

/**
 * @file The edit rules of the dateRange input widget, as pure functions on the local times. A new
 * value starts one hour long (all day: one day) and takes the display zone. Moving the start keeps
 * the duration as wall clock time. A zone change keeps the wall time, because the local time is the
 * truth. Ticking all day keeps the days and drops the zone, back to timed it starts at 09:00 for
 * one hour. The end of an all-day value is the day after the last day (exclusive), the widget shows
 * the last day. The widget writes only startLocal, endLocal, allDay and timeZone, so the server
 * derives the moments again. Without seconds in the widget a moved end loses its seconds too.
 */

/** Seconds of the default length of a new timed value. */
const DEFAULT_SECONDS = 60 * 60;

/** The time of day a value gets when all day is turned off. */
const DEFAULT_TIME = "T09:00";

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::(\d{2}))?$/;
const LOCAL_DAY = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (text: string | undefined): text is string => typeof text === "string" && LOCAL_DAY.test(text);
const isLocalTime = (text: string | undefined): text is string => typeof text === "string" && LOCAL_TIME.test(text);

/** The day of a local time or a day, "YYYY-MM-DD". */
const dayOf = (local: string): string => local.slice(0, 10);

/** A new value that starts at start, in the display zone when it is timed. */
export function newRange(start: string, allDay: boolean, displayZone: string): IDateRangeValue {
    if (allDay) return { startLocal: start, endLocal: addDays(start, 1), allDay: true };
    return { startLocal: start, endLocal: addLocalSeconds(start, DEFAULT_SECONDS), timeZone: displayZone };
}

/**
 * The value with a new start. The end moves with it, so the duration stays. Without keepSeconds the
 * moved end drops its seconds, because a picker to the minute could not show them.
 */
export function withStart(value: IDateRangeValue | null, start: string, displayZone: string, keepSeconds = true): IDateRangeValue {
    if (!value) return newRange(start, false, displayZone);
    if (value.allDay === true) {
        if (!isDay(value.startLocal) || !isDay(value.endLocal)) return newRange(start, true, displayZone);
        return { ...toStored(value), startLocal: start, endLocal: addDays(value.endLocal, daysBetween(value.startLocal, start)) };
    }
    if (!isLocalTime(value.startLocal) || !isLocalTime(value.endLocal)) {
        return { ...newRange(start, false, displayZone), timeZone: value.timeZone || displayZone };
    }
    const end = addLocalSeconds(start, localSecondsBetween(value.startLocal, value.endLocal));
    return { ...toStored(value), startLocal: start, endLocal: keepSeconds ? end : setLocalSeconds(end, 0) };
}

/** The value with a new end. For all day end is the last day, the stored end is the day after. */
export function withEnd(value: IDateRangeValue, end: string): IDateRangeValue {
    return { ...toStored(value), endLocal: value.allDay === true ? addDays(end, 1) : end };
}

/** The last day of an all-day value, null for a timed value or an end that is no day. */
export function inclusiveEndDay(value: IDateRangeValue | null): string | null {
    if (!value || value.allDay !== true || !isDay(value.endLocal)) return null;
    return addDays(value.endLocal, -1);
}

/** The value as all day or as timed. All day keeps every day the value touches and drops the zone. */
export function withAllDay(value: IDateRangeValue, allDay: boolean, displayZone: string): IDateRangeValue {
    if ((value.allDay === true) === allDay) return value;
    const startDay = dayOf(value.startLocal);
    if (!allDay) return newRange(`${startDay}${DEFAULT_TIME}`, false, displayZone);
    const endDay = dayOf(value.endLocal);
    // An end at midnight does not touch its day.
    const endsAtMidnight = /T00:00(?::00)?$/.test(value.endLocal);
    let lastDay = endsAtMidnight ? addDays(endDay, -1) : endDay;
    if (!isDay(lastDay) || lastDay < startDay) lastDay = startDay;
    return { startLocal: startDay, endLocal: addDays(lastDay, 1), allDay: true };
}

/** The value in another zone. The local times stay, so the wall time stays. */
export function withZone(value: IDateRangeValue, timeZone: string): IDateRangeValue {
    return { ...toStored(value), timeZone };
}

/** The value of the DateTimePicker, which works to the minute: "YYYY-MM-DDTHH:mm" or null. */
export function pickerValue(local: string | undefined): string | null {
    return local ? local.slice(0, 16) : null;
}

/** The seconds of a local time, 0 when it has none. */
export function secondsOf(local: string | undefined): number {
    const match = local ? LOCAL_TIME.exec(local) : null;
    return match?.[1] ? Number(match[1]) : 0;
}

/** The local time with these seconds. Zero seconds are left out, as herp-times writes them. */
export function setLocalSeconds(local: string, seconds: number): string {
    const minute = local.slice(0, 16);
    return seconds === 0 ? minute : `${minute}:${String(seconds).padStart(2, "0")}`;
}

/**
 * The local time from a picker that works to the minute. With seconds on it keeps the stored
 * seconds, without them a change drops them.
 */
export function fromPicker(next: string, stored: string | undefined, keepSeconds: boolean): string {
    return keepSeconds ? setLocalSeconds(next, secondsOf(stored)) : next;
}

/** Only the parts the widget writes: the local times, allDay when true and the zone of a timed value. */
export function toStored(value: IDateRangeValue): IDateRangeValue {
    if (value.allDay === true) return { startLocal: value.startLocal, endLocal: value.endLocal, allDay: true };
    return value.timeZone
        ? { startLocal: value.startLocal, endLocal: value.endLocal, timeZone: value.timeZone }
        : { startLocal: value.startLocal, endLocal: value.endLocal };
}

/** The first problem of a value as herp-times checks it, undefined when it is fine or empty. */
export function firstProblem(value: IDateRangeValue | null, displayZone: string): DateRangeProblem | undefined {
    if (!value) return undefined;
    return validateDateRange(value, displayZone)[0];
}

/** The range as text in the display zone. A value that is not valid shows its local times as they are. */
export function rangeText(value: IDateRangeValue | null, displayZone: string, locale: string): string {
    if (!value) return "";
    try {
        return formatRangeInZone(value, displayZone, locale);
    } catch {
        return `${value.startLocal ?? ""} – ${value.endLocal ?? ""}`;
    }
}

/** The zones of the browser, UTC, the display zone and the stored zone, once each and sorted. */
export function zoneOptions(displayZone: string, stored: string | undefined): string[] {
    const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    const zones = new Set<string>([...known, "UTC", displayZone]);
    if (stored) zones.add(stored);
    return [...zones].sort();
}
