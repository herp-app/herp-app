import type { Day } from "herp-times";
import type { CalendarTarget } from "./calendarDrop";
import type { ICalendarOccurrence } from "./calendarTypes";
import { addDays, daysBetween, minutesOfDay } from "herp-times";
import { minuteAt, snapMinute } from "./calendarGrid";

/**
 * @file Which target lies under the pointer during a drag or a create, as pure geometry. The
 * component reads the rectangles of the day columns, of the all-day band and of the month cells
 * from the page (viewport pixels) and hands them in. A point in a day column below the top of the
 * grid is a slot: its wall minute from the height of an hour, minus the grab offset (where the entry
 * was grabbed), snapped (to the nearest step for a drag, down for a click), and kept inside the
 * day so an entry never starts after the last step (an end may be midnight). A point outside the
 * visible part of the scrolled grid is no slot. A point in the band is the all-day target of the
 * column below it. A point in a month cell is that day. A move shifts the entry by the way the
 * pointer went since it grabbed it (shiftTarget), so the entry keeps the place where it was grabbed,
 * also when it was grabbed on a later day. No zone and no React here.
 */

const DAY_MINUTES = 24 * 60;

/** A day column of the time grid, left and right in viewport pixels. */
export interface ICalendarColumnRect {
    day: Day;
    left: number;
    right: number;
}

/** A day cell of the month, in viewport pixels. */
export interface ICalendarCellRect extends ICalendarColumnRect {
    top: number;
    bottom: number;
}

/** What the pointer can land on. */
export interface ICalendarGeometry {
    columns: ReadonlyArray<ICalendarColumnRect>;
    /** The viewport y of minute 0 of the grid (it moves while the grid scrolls). */
    gridTop?: number;
    /** The visible part of the scrolled grid. A point above or below it (behind the day headers) is no slot. */
    viewport?: { top: number; bottom: number };
    hourHeight?: number;
    /** The all-day band of the week and the day. */
    band?: { top: number; bottom: number };
    monthCells?: ReadonlyArray<ICalendarCellRect>;
}

const inside = (value: number, from: number, to: number): boolean => value >= from && value < to;

export interface ITargetOptions {
    /** "nearest" (a drag) or "floor" (a click starts in the slot under the pointer). Default nearest. */
    round?: "nearest" | "floor";
    /** The latest minute of a slot: a start ends one step before midnight, an end (a resize, a pull) may be 1440. */
    maxMinute?: number;
}

/** The target under the point (x, y), undefined outside every area. */
export function targetAt(x: number, y: number, geometry: ICalendarGeometry, snapMinutes: number, grabOffsetMinutes = 0, options: ITargetOptions = {}): CalendarTarget | undefined {
    const cell = geometry.monthCells?.find((candidate) => inside(x, candidate.left, candidate.right) && inside(y, candidate.top, candidate.bottom));
    if (cell) return { kind: "monthDay", day: cell.day };
    const column = geometry.columns.find((candidate) => inside(x, candidate.left, candidate.right));
    if (!column) return undefined;
    if (geometry.band && inside(y, geometry.band.top, geometry.band.bottom)) return { kind: "allDay", day: column.day };
    if (geometry.gridTop === undefined || !geometry.hourHeight || y < geometry.gridTop) return undefined;
    if (geometry.viewport && !inside(y, geometry.viewport.top, geometry.viewport.bottom)) return undefined;
    const raw = Math.max(0, minuteAt(y - geometry.gridTop, geometry.hourHeight) - grabOffsetMinutes);
    const step = Math.max(1, snapMinutes);
    const snapped = options.round === "floor" ? Math.floor(raw / step) * step : snapMinute(raw, step);
    const minute = Math.min(Math.max(snapped, 0), options.maxMinute ?? DAY_MINUTES - step);
    return { kind: "slot", day: column.day, minute };
}

const dayPart = (local: string): Day => local.slice(0, 10);

/**
 * The target a moved entry starts at: the entry moves by the way the pointer went since it grabbed
 * the entry (`grab`), in minutes on the time grid and in days in the band and the month. So an entry
 * grabbed at its middle, on its second day or near the end of a bar keeps that place under the
 * pointer. When the entry changes its kind (a timed entry into the band, an all-day one into the
 * grid) or nothing was grabbed, the target stays as it is.
 */
export function shiftTarget(occurrence: ICalendarOccurrence, grab: CalendarTarget | undefined, target: CalendarTarget): CalendarTarget {
    if (!grab || grab.kind !== target.kind) return target;
    if (target.kind === "slot" && grab.kind === "slot") {
        if (occurrence.allDay) return target;
        const moved = daysBetween(grab.day, target.day) * DAY_MINUTES + target.minute - grab.minute;
        const fromStart = minutesOfDay(occurrence.startLocal) + moved;
        const days = Math.floor(fromStart / DAY_MINUTES);
        return { kind: "slot", day: addDays(dayPart(occurrence.startLocal), days), minute: fromStart - days * DAY_MINUTES };
    }
    if (target.kind === "slot") return target;
    return { kind: target.kind, day: addDays(dayPart(occurrence.startLocal), daysBetween(grab.day, target.day)) };
}
