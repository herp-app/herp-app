import { CALENDAR_DEFAULT_DURATION_MINUTES, type IValues } from "herp-types";
import {
    addDays,
    addLocalSeconds,
    canonicalTimeZone,
    dayBounds,
    daysBetween,
    isTimeZone,
    localSecondsBetween,
    minutesOfDay,
    toInstant,
    toLocal,
    type Day,
} from "herp-times";
import { sameFieldValue } from "../writes/pendingWrites";
import type { ICalendarFieldsTime, ICalendarOccurrence, ICalendarRangeTime, ICalendarTime } from "./calendarTypes";

/**
 * @file The writes of the calendar (stage F3): what a move, a resize or a create sets on a record.
 * A target is a slot in the time grid, the all-day band or a day of the month. A dateRange always
 * gets its whole value (local times plus zone, or days with allDay), the server derives the
 * moments. A moved dateRange keeps its own zone (decision 11), a resize stays inside the start day
 * (decision 13). The length of a timed dateRange is wall clock time in its own zone, also on a day
 * the clock changes. Every zone in a dateRange is written in its canonical spelling, the one the
 * server stores, so the loaded value shows the write. Date fields get ISO moments, dateOnly fields
 * get days, a dateOnly end is the last day (decision 5a), and an all-day date field lies on its day
 * in the display zone (decision 5b). An empty optional end stays empty on a move. isNoChange finds a
 * drop or a resize that changes nothing. Every zone is a parameter. No React here.
 */

/** Where a drag ends or where a create starts or ends. */
export type CalendarTarget =
    /** A time slot in the week/day grid: the day and the (already snapped) wall minute 0..1440 in the display zone. */
    | { kind: "slot"; day: Day; minute: number }
    /** The all-day band of the week/day grid: the entry becomes or stays all day. */
    | { kind: "allDay"; day: Day }
    /** A day cell of the month: only the day changes, a timed entry keeps its own clock time. */
    | { kind: "monthDay"; day: Day };

/** The fields a write sets on the record (a PUT of changed fields). Undefined = not possible for this time kind (no write, the drop is refused). */
export type CalendarPatch = Record<string, unknown> | undefined;

type ISlotTarget = Extract<CalendarTarget, { kind: "slot" }>;

const MINUTE_MS = 60 * 1000;
const DAY_SECONDS = 24 * 60 * 60;
const DAY_MINUTES = 24 * 60;

/** A stored dateOnly value, "YYYY-MM-DD" maybe followed by a time. */
const DATE_ONLY_VALUE = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

/** The stored dateRange value as the calendar reads it. */
interface IRangeValue {
    startLocal: string;
    endLocal: string;
    timeZone?: string;
}

/** Can entries of this time be switched between all day and timed (a dateRange, or single fields with an allDay field)? */
export function canSwitchAllDay(time: ICalendarTime): boolean {
    // a dateOnly start is always all day, so its all-day field has no use
    return time.kind === "range" || (!!time.allDayKey && time.startType === "date");
}

/** Can an entry of this time be resized (a dateRange, or single fields with an end field)? */
export function canResize(time: ICalendarTime): boolean {
    return time.kind === "range" || !!time.endKey;
}

function isEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === "";
}

/** The day of a stored dateOnly value, undefined when it can not be read. */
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

/** The local day of a local time or a day. */
function dayPart(local: string): Day {
    return local.slice(0, 10);
}

/** The display-local time of a slot. The minute 1440 is the next midnight. */
function slotLocal(day: Day, minute: number): string {
    const whole = Math.min(DAY_MINUTES, Math.max(0, Math.round(minute)));
    if (whole === DAY_MINUTES) return `${addDays(day, 1)}T00:00`;
    const hours = String(Math.floor(whole / 60)).padStart(2, "0");
    const minutes = String(whole % 60).padStart(2, "0");
    return `${day}T${hours}:${minutes}`;
}

/** The moment of a slot in the display zone. A time in the gap of a time change moves forward. */
function slotMoment(target: ISlotTarget, zone: string): Date {
    return toInstant(slotLocal(target.day, target.minute), zone);
}

/** The moment some days later at the same wall clock time in the zone. */
function shiftMomentDays(moment: Date, days: number, zone: string): Date {
    return toInstant(addLocalSeconds(toLocal(moment, zone), days * DAY_SECONDS), zone);
}

/** The moment where a day starts in the zone, as ISO text. */
function dayStartIso(day: Day, zone: string): string {
    return dayBounds(day, zone).start.toISOString();
}

/** The dateRange value of a record, undefined when it is none. */
function rangeValueOf(occurrence: ICalendarOccurrence, time: ICalendarRangeTime): IRangeValue | undefined {
    const value = occurrence.record[time.key];
    if (!value || typeof value !== "object") return undefined;
    const { startLocal, endLocal, timeZone } = value as Record<string, unknown>;
    if (typeof startLocal !== "string" || typeof endLocal !== "string") return undefined;
    return { startLocal, endLocal, ...(typeof timeZone === "string" ? { timeZone } : {}) };
}

/** The own zone of a timed dateRange. A value without a valid zone is shown in the display zone. */
function ownZoneOf(value: IRangeValue, displayZone: string): string {
    return value.timeZone && isTimeZone(value.timeZone) ? value.timeZone : displayZone;
}

/** A timed dateRange value. The zone gets the canonical spelling, the server stores it like that. */
function timedRange(time: ICalendarRangeTime, startLocal: string, endLocal: string, timeZone: string): Record<string, unknown> {
    return { [time.key]: { startLocal, endLocal, timeZone: canonicalTimeZone(timeZone) } };
}

function allDayRange(time: ICalendarRangeTime, firstDay: Day, endDay: Day): Record<string, unknown> {
    return { [time.key]: { startLocal: firstDay, endLocal: endDay, allDay: true } };
}

/** The wall clock seconds of a timed range, the default length when the value has none. */
function rangeSeconds(value: IRangeValue, fallbackMinutes: number): number {
    const seconds = localSecondsBetween(value.startLocal, value.endLocal);
    return seconds > 0 ? seconds : fallbackMinutes * 60;
}

/** The days of an all-day range, at least one. */
function rangeDays(value: IRangeValue): number {
    return Math.max(1, daysBetween(value.startLocal, value.endLocal));
}

/** The values of a one-day or longer all-day entry of single fields. lastDay is inclusive. */
function allDayFields(time: ICalendarFieldsTime, firstDay: Day, lastDay: Day, zone: string, withEnd: boolean): Record<string, unknown> {
    if (time.startType === "dateOnly") {
        const values: Record<string, unknown> = { [time.startKey]: firstDay };
        if (time.endKey && withEnd) {
            // a date end of a dateOnly start shows its local day as the last day
            values[time.endKey] = time.endType === "dateOnly" ? lastDay : dayStartIso(lastDay, zone);
        }
        return values;
    }
    const values: Record<string, unknown> = { [time.startKey]: dayStartIso(firstDay, zone) };
    if (time.endKey && withEnd) {
        values[time.endKey] = time.endType === "dateOnly" ? lastDay : dayStartIso(addDays(lastDay, 1), zone);
    }
    return values;
}

/** The values of a timed entry of single fields from start to end. A dateOnly end gets the last day it touches. */
function timedFields(time: ICalendarFieldsTime, start: Date, end: Date, zone: string, withEnd: boolean): Record<string, unknown> {
    const values: Record<string, unknown> = { [time.startKey]: start.toISOString() };
    if (time.endKey && withEnd) {
        values[time.endKey] = time.endType === "dateOnly" ? lastTouchedDay(start, end, zone) : end.toISOString();
    }
    return values;
}

/** The last local day an entry touches: an end at the start of a day does not touch that day. */
function lastTouchedDay(start: Date, end: Date, zone: string): Day {
    const firstDay = dayPart(toLocal(start, zone));
    const endDay = dayPart(toLocal(end, zone));
    const atDayStart = dayBounds(endDay, zone).start.getTime() === end.getTime();
    const lastDay = atDayStart ? addDays(endDay, -1) : endDay;
    return daysBetween(firstDay, lastDay) >= 0 ? lastDay : firstDay;
}

interface IMoveInput {
    time: ICalendarTime;
    occurrence: ICalendarOccurrence;
    target: CalendarTarget;
    displayZone: string;
    /** The length of a timed entry made from an all-day one, minutes. */
    defaultDurationMinutes: number;
}

function planRangeMove(input: IMoveInput, time: ICalendarRangeTime): CalendarPatch {
    const { occurrence, target, displayZone, defaultDurationMinutes } = input;
    const value = rangeValueOf(occurrence, time);
    if (!value) return undefined;
    if (occurrence.allDay) {
        if (target.kind === "slot") {
            const startLocal = toLocal(slotMoment(target, displayZone), displayZone);
            return timedRange(time, startLocal, addLocalSeconds(startLocal, defaultDurationMinutes * 60), displayZone);
        }
        return allDayRange(time, target.day, addDays(target.day, rangeDays(value)));
    }
    const zone = ownZoneOf(value, displayZone);
    const seconds = rangeSeconds(value, defaultDurationMinutes);
    if (target.kind === "allDay") return allDayRange(time, target.day, addDays(target.day, 1));
    if (target.kind === "monthDay") {
        // the day moves as shown in the display zone, the clock time stays in the own zone
        const shift = daysBetween(dayPart(occurrence.startLocal), target.day) * DAY_SECONDS;
        const startLocal = addLocalSeconds(value.startLocal, shift);
        return timedRange(time, startLocal, addLocalSeconds(startLocal, seconds), zone);
    }
    // the dropped moment, as local time in the own zone of the entry (decision 11)
    const startLocal = toLocal(slotMoment(target, displayZone), zone);
    return timedRange(time, startLocal, addLocalSeconds(startLocal, seconds), zone);
}

function planDayStartMove(input: IMoveInput, time: ICalendarFieldsTime): CalendarPatch {
    const { occurrence, target, displayZone } = input;
    // a dateOnly start is always all day, any target moves it to that day
    const firstDay = dayPart(occurrence.startLocal);
    const shift = daysBetween(firstDay, target.day);
    const values: Record<string, unknown> = { [time.startKey]: target.day };
    if (!time.endKey) return values;
    const endValue = occurrence.record[time.endKey];
    if (isEmpty(endValue)) return values;
    if (time.endType === "dateOnly") {
        const lastDay = dayOf(endValue);
        if (lastDay) values[time.endKey] = addDays(lastDay, shift);
        return values;
    }
    // a date end: its local day is the last day, it moves by the same days
    const lastDay = addDays(dayPart(occurrence.endLocal), -1);
    values[time.endKey] = dayStartIso(addDays(lastDay, shift), displayZone);
    return values;
}

function planDateMove(input: IMoveInput, time: ICalendarFieldsTime): CalendarPatch {
    const { occurrence, target, displayZone, defaultDurationMinutes } = input;
    const endValue = time.endKey ? occurrence.record[time.endKey] : undefined;
    const withEnd = !!time.endKey && !isEmpty(endValue);
    if (occurrence.allDay) {
        if (target.kind === "slot") {
            if (!time.allDayKey) return undefined;
            const start = slotMoment(target, displayZone);
            const end = new Date(start.getTime() + defaultDurationMinutes * MINUTE_MS);
            return { ...timedFields(time, start, end, displayZone, withEnd), [time.allDayKey]: false };
        }
        const dayCount = Math.max(1, daysBetween(occurrence.startLocal, occurrence.endLocal));
        return allDayFields(time, target.day, addDays(target.day, dayCount - 1), displayZone, withEnd);
    }
    if (target.kind === "allDay") {
        if (!time.allDayKey) return undefined;
        return { ...allDayFields(time, target.day, target.day, displayZone, withEnd), [time.allDayKey]: true };
    }
    const length = occurrence.end.getTime() - occurrence.start.getTime();
    const start = target.kind === "slot"
        ? slotMoment(target, displayZone)
        // the day moves, the clock time in the display zone stays
        : shiftMomentDays(occurrence.start, daysBetween(dayPart(occurrence.startLocal), target.day), displayZone);
    const values: Record<string, unknown> = { [time.startKey]: start.toISOString() };
    if (!time.endKey || !withEnd) return values;
    if (time.endType === "dateOnly") {
        const lastDay = dayOf(endValue);
        const shift = daysBetween(dayPart(occurrence.startLocal), dayPart(toLocal(start, displayZone)));
        if (lastDay) values[time.endKey] = addDays(lastDay, shift);
        return values;
    }
    values[time.endKey] = new Date(start.getTime() + length).toISOString();
    return values;
}

/**
 * Moves an entry so it starts at the target. The length stays (wall-clock length in its own zone for a
 * dateRange; moment length for date fields; days for all day). slot = timed start at that display-local
 * minute; for a dateRange the new moment is written as local time IN THE ENTRY'S OWN ZONE (timeZone kept).
 * A timed entry moved to "allDay" becomes all day on that day (one day long; the zone is dropped for a
 * dateRange; for fields the allDay field is set true and the start is the start of that day in the
 * display zone). An all-day entry moved to a slot becomes timed with `defaultDurationMinutes` length
 * (dateRange: timeZone = displayZone; fields: allDay false). monthDay keeps the kind: an all-day entry
 * shifts its days, a timed entry shifts its start day by the days between its display-local start day
 * and the target, keeping its own clock time and length. A dateOnly start is always all day, so any
 * target moves it to that day. An empty optional end stays empty. Returns undefined when the time
 * kind can not do it (an allDay target without canSwitchAllDay) or the stored value can not be read.
 */
export function planMove(input: IMoveInput): CalendarPatch {
    const { time } = input;
    if (time.kind === "range") return planRangeMove(input, time);
    return time.startType === "dateOnly" ? planDayStartMove(input, time) : planDateMove(input, time);
}

interface IResizeInput {
    time: ICalendarTime;
    occurrence: ICalendarOccurrence;
    target: CalendarTarget;
    displayZone: string;
    snapMinutes: number;
}

/** The new end moment of a timed entry on its start day, at least one snap step after the start. */
function resizedEnd(input: IResizeInput, target: ISlotTarget): Date {
    const { occurrence, displayZone, snapMinutes } = input;
    const startMinute = minutesOfDay(occurrence.startLocal);
    const minute = Math.min(DAY_MINUTES, Math.max(target.minute, Math.ceil(startMinute + Math.max(1, snapMinutes))));
    return toInstant(slotLocal(target.day, minute), displayZone);
}

/**
 * Resizes an entry: slot = new end of a timed entry on its own start day (decision 13: only inside the day;
 * the end is at least one `snapMinutes` after the start; an end at 1440 is the next midnight); allDay or
 * monthDay = new LAST day of an all-day entry (inclusive; at least its first day). A dateRange writes the
 * end in its own zone. Undefined when !canResize, or a slot on another day, or the kinds do not fit.
 */
export function planResize(input: IResizeInput): CalendarPatch {
    const { time, occurrence, target, displayZone } = input;
    if (!canResize(time)) return undefined;
    const firstDay = dayPart(occurrence.startLocal);
    if (occurrence.allDay) {
        if (target.kind === "slot") return undefined;
        const lastDay = daysBetween(firstDay, target.day) >= 0 ? target.day : firstDay;
        if (time.kind === "range") {
            const value = rangeValueOf(occurrence, time);
            return value ? allDayRange(time, value.startLocal, addDays(lastDay, 1)) : undefined;
        }
        if (!time.endKey) return undefined;
        return { [time.endKey]: allDayFields(time, firstDay, lastDay, displayZone, true)[time.endKey] };
    }
    if (target.kind !== "slot" || target.day !== firstDay) return undefined;
    const end = resizedEnd(input, target);
    if (time.kind === "range") {
        const value = rangeValueOf(occurrence, time);
        if (!value) return undefined;
        const zone = ownZoneOf(value, displayZone);
        const endLocal = toLocal(end, zone);
        // when the own zone sets the clock back, a later moment can be an earlier wall time
        if (localSecondsBetween(value.startLocal, endLocal) <= 0) return undefined;
        return timedRange(time, value.startLocal, endLocal, zone);
    }
    // a dateOnly end can not hold a time
    if (!time.endKey || time.endType === "dateOnly") return undefined;
    return { [time.endKey]: end.toISOString() };
}

/** The first and the last day of a create, in order. */
function createDays(start: CalendarTarget, end: CalendarTarget | undefined): [Day, Day] {
    if (!end || daysBetween(start.day, end.day) >= 0) return [start.day, end?.day ?? start.day];
    return [end.day, start.day];
}

/**
 * The start and the end local time of a timed dateRange create in the zone, in order. A time in the
 * gap of a time change moves forward. No or the same end gives the default length as wall clock
 * time, so a start in the repeated hour of a fall-back day still gets an end after it.
 */
function createLocals(start: ISlotTarget, end: CalendarTarget | undefined, zone: string, minutes: number): [string, string] {
    const first = toLocal(slotMoment(start, zone), zone);
    const second = end?.kind === "slot" ? toLocal(slotMoment(end, zone), zone) : undefined;
    if (!second || second === first) return [first, addLocalSeconds(first, minutes * 60)];
    return localSecondsBetween(first, second) > 0 ? [first, second] : [second, first];
}

/** The start and the end moment of a timed create of date fields, in order. No or the same end gives the default length. */
function createMoments(start: ISlotTarget, end: CalendarTarget | undefined, zone: string, minutes: number): [Date, Date] {
    const first = slotMoment(start, zone);
    const second = end?.kind === "slot" ? slotMoment(end, zone) : undefined;
    if (!second || second.getTime() === first.getTime()) return [first, new Date(first.getTime() + minutes * MINUTE_MS)];
    return second.getTime() > first.getTime() ? [first, second] : [second, first];
}

/**
 * The values of a new record that starts at `start` (and ends at `end`, else after the default length:
 * fields.defaultDuration, or CALENDAR_DEFAULT_DURATION_MINUTES for a dateRange; or one day for all day).
 * slot → timed (dateRange: { startLocal, endLocal, timeZone: displayZone }; fields: start/end ISO, allDay false
 * if an allDay field exists); allDay/monthDay → all day (dateRange { startLocal: day, endLocal: lastDay+1,
 * allDay: true }; fields with allDay field: start = start of the day in the display zone, end = start of the
 * day after the last day if an end field exists, allDay true). A dateOnly start is always all day (the end
 * dateOnly is the last day inclusive). Date fields without an allDay field get the start of the day as a
 * timed entry of defaultDuration. Keys are the record keys of the time (time.key / startKey etc.).
 */
export function planCreate(input: { time: ICalendarTime; start: CalendarTarget; end?: CalendarTarget; displayZone: string }): Record<string, unknown> {
    const { time, start, end, displayZone } = input;
    if (time.kind === "range") {
        if (start.kind === "slot") {
            const [startLocal, endLocal] = createLocals(start, end, displayZone, CALENDAR_DEFAULT_DURATION_MINUTES);
            return timedRange(time, startLocal, endLocal, displayZone);
        }
        const [firstDay, lastDay] = createDays(start, end);
        return allDayRange(time, firstDay, addDays(lastDay, 1));
    }
    if (time.startType === "dateOnly") {
        const [firstDay, lastDay] = createDays(start, end);
        return allDayFields(time, firstDay, lastDay, displayZone, true);
    }
    if (start.kind === "slot") {
        const [first, second] = createMoments(start, end, displayZone, time.defaultDuration);
        const values = timedFields(time, first, second, displayZone, true);
        return time.allDayKey ? { ...values, [time.allDayKey]: false } : values;
    }
    if (time.allDayKey) {
        const [firstDay, lastDay] = createDays(start, end);
        return { ...allDayFields(time, firstDay, lastDay, displayZone, true), [time.allDayKey]: true };
    }
    // without an all-day field a day becomes a timed entry from the start of the day
    const first = dayBounds(start.day, displayZone).start;
    return timedFields(time, first, new Date(first.getTime() + time.defaultDuration * MINUTE_MS), displayZone, true);
}

/** Whether two zone names are the same zone, in any spelling. */
function sameZone(loaded: unknown, wanted: unknown): boolean {
    if (loaded === wanted) return true;
    if (!isTimeZone(loaded) || !isTimeZone(wanted)) return false;
    return canonicalTimeZone(loaded) === canonicalTimeZone(wanted);
}

/** Whether the stored dateRange value shows the written one. The zone may be in another spelling. */
function sameRangeValue(loaded: unknown, wanted: unknown): boolean {
    if (!wanted || typeof wanted !== "object" || Array.isArray(wanted)) return sameFieldValue(loaded, wanted);
    if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) return false;
    const { timeZone, ...rest } = wanted as Record<string, unknown>;
    if (timeZone !== undefined && !sameZone((loaded as Record<string, unknown>).timeZone, timeZone)) return false;
    return sameFieldValue(loaded, rest);
}

/**
 * Whether every value of the patch already shows in the record, so a write would change nothing
 * (a drop on the same slot, a resize to the same end, a touch that was only held). Uses the same
 * rules as the pending writes: the same moment in another text is the same, a dateRange shows the
 * write when its local times are the same. The zone of a dateRange may be in another spelling.
 */
export function isNoChange(time: ICalendarTime, record: IValues, patch: Record<string, unknown>): boolean {
    return Object.entries(patch).every(([key, value]) => time.kind === "range" && key === time.key
        ? sameRangeValue(record[key], value)
        : sameFieldValue(record[key], value));
}
