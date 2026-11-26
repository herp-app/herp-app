import { addDays, daysBetween, localSecondsBetween, minutesOfDay, type Day } from "herp-times";
import type { IViewDay } from "../time/viewDays";
import { placeBars } from "./calendarLanes";
import type { ICalendarOccurrence, ICalendarPlacedBar } from "./calendarTypes";

/**
 * @file The layout of the month view (plan 5.4 "Monat"). The shown days of the grid are split into
 * rows at each week start. In a row, all-day entries and timed entries over more than one day (or of
 * 24 hours and more) are bars packed into lanes; the other timed entries are items, the short lines
 * of their day. All-day background entries only tint their days, timed background entries are left
 * out of the month. layoutMonthWeek then fits a row into a number of text rows per cell and counts
 * what does not fit for "+N". Only the local texts in the display zone are read, never with the zone
 * of the process. No React here.
 */

/** One row of the month grid. */
export interface ICalendarMonthWeek {
    /** The shown days of this row, in order. */
    days: Day[];
    /** Bars of this row (all-day entries, and timed entries that cross midnight or last 24 h and more), lanes packed per row with placeBars; indexes into `days`. */
    bars: ICalendarPlacedBar[];
    /** Timed entries that start and end on one day (end at the next local midnight counts as the same day), per day, sorted by start then longer first. */
    items: Record<Day, ICalendarOccurrence[]>;
    /** All-day background entries per day (the cell is tinted); timed background entries are left out of the month. */
    backgroundDays: Record<Day, ICalendarOccurrence[]>;
}

/** What one day cell of a row shows. */
export interface ICalendarMonthCell {
    /** Entries of this day that the cell shows as lines (items). */
    items: ICalendarOccurrence[];
    /** Number of entries of this day that are hidden (bars in hidden lanes + items that do not fit). 0 = no "+N". */
    hidden: number;
    /** Every entry of the day (bars covering it + items), for the "+N more" popover, all-day first then by start. */
    all: ICalendarOccurrence[];
}

/** A row fitted into the text rows of its cells. */
export interface ICalendarMonthWeekLayout {
    /** How many bar lanes the row shows (the same for every day of the row). */
    barRows: number;
    /** The bars in a shown lane (lane < barRows). */
    bars: ICalendarPlacedBar[];
    cells: Record<Day, ICalendarMonthCell>;
}

/** The first and the last day (inclusive) an entry covers in local days. */
export interface ICalendarDaySpan {
    firstDay: Day;
    lastDay: Day;
}

const DAY_SECONDS = 24 * 60 * 60;

/**
 * The local days an occurrence covers. All-day: from its start day to the day before its end day.
 * Timed: an end at the next local midnight does not touch that day (like calendarSplit). An entry
 * always has at least its start day.
 */
export function daySpanOf(occurrence: ICalendarOccurrence): ICalendarDaySpan {
    const firstDay = occurrence.startLocal.slice(0, 10);
    const endDay = occurrence.endLocal.slice(0, 10);
    if (occurrence.allDay) {
        return { firstDay, lastDay: daysBetween(firstDay, endDay) > 0 ? addDays(endDay, -1) : firstDay };
    }
    if (localSecondsBetween(occurrence.startLocal, occurrence.endLocal) <= 0) return { firstDay, lastDay: firstDay };
    const lastDay = minutesOfDay(occurrence.endLocal) === 0 ? addDays(endDay, -1) : endDay;
    return { firstDay, lastDay: daysBetween(firstDay, lastDay) > 0 ? lastDay : firstDay };
}

/** True when the day lies inside the span. The days are "YYYY-MM-DD", so the text order is the day order. */
function inSpan(day: Day, span: ICalendarDaySpan): boolean {
    return day >= span.firstDay && day <= span.lastDay;
}

/** By start moment, then the longer one first, then by id. */
function compareByStart(left: ICalendarOccurrence, right: ICalendarOccurrence): number {
    const startDelta = left.start.getTime() - right.start.getTime();
    if (startDelta !== 0) return startDelta;
    const endDelta = right.end.getTime() - left.end.getTime();
    if (endDelta !== 0) return endDelta;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/** All-day entries first, then by start moment, then the longer one first, then by id. */
export function compareOccurrences(left: ICalendarOccurrence, right: ICalendarOccurrence): number {
    if (left.allDay !== right.allDay) return left.allDay ? -1 : 1;
    return compareByStart(left, right);
}

/** True when an entry is a bar in the month: all day, over more than one day, or 24 hours and more. */
function isMonthBar(occurrence: ICalendarOccurrence, span: ICalendarDaySpan): boolean {
    if (occurrence.allDay || span.lastDay !== span.firstDay) return true;
    return localSecondsBetween(occurrence.startLocal, occurrence.endLocal) >= DAY_SECONDS;
}

/** An empty list for each day. */
function listsOf(days: ReadonlyArray<Day>): Record<Day, ICalendarOccurrence[]> {
    return Object.fromEntries(days.map((day) => [day, [] as ICalendarOccurrence[]]));
}

/** The shown days split into rows. A row starts at each week start, the first day always starts one. */
function rowsOf(days: ReadonlyArray<IViewDay>): Day[][] {
    const rows: Day[][] = [];
    for (const entry of days) {
        if (entry.startsWeek || rows.length === 0) rows.push([]);
        rows[rows.length - 1].push(entry.day);
    }
    return rows;
}

/** Splits the shown days into rows (a new row at each `startsWeek`) and lays out the non-background entries of each row. */
export function monthWeeksOf(days: ReadonlyArray<IViewDay>, occurrences: ReadonlyArray<ICalendarOccurrence>): ICalendarMonthWeek[] {
    const bars: ICalendarOccurrence[] = [];
    const items: Array<{ occurrence: ICalendarOccurrence; day: Day }> = [];
    const backgrounds: Array<{ occurrence: ICalendarOccurrence; span: ICalendarDaySpan }> = [];
    for (const occurrence of occurrences) {
        const span = daySpanOf(occurrence);
        if (occurrence.background) {
            // a timed background entry has no place in the month
            if (occurrence.allDay) backgrounds.push({ occurrence, span });
        } else if (isMonthBar(occurrence, span)) {
            bars.push(occurrence);
        } else {
            items.push({ occurrence, day: span.firstDay });
        }
    }
    return rowsOf(days).map((rowDays) => {
        const rowItems = listsOf(rowDays);
        for (const item of items) rowItems[item.day]?.push(item.occurrence);
        for (const list of Object.values(rowItems)) list.sort(compareByStart);
        const backgroundDays = listsOf(rowDays);
        for (const day of rowDays) {
            for (const background of backgrounds) {
                if (inSpan(day, background.span)) backgroundDays[day].push(background.occurrence);
            }
        }
        return { days: rowDays, bars: placeBars(bars, rowDays), items: rowItems, backgroundDays };
    });
}

/**
 * Fits a row into `rows` text rows per cell. If no day overflows, every lane and item shows.
 * If any day of the row would need more than `rows`, the row keeps its last text row for "+N":
 * barRows = min(laneCount, rows - 1) for the whole row, and each day shows items in the rows left
 * (rows - 1 - barRows on an overflowing day, rows - barRows otherwise). hidden counts the bars of
 * the day in lanes >= barRows plus its items that do not fit.
 */
export function layoutMonthWeek(week: ICalendarMonthWeek, rows: number): ICalendarMonthWeekLayout {
    const laneCount = week.bars.reduce((count, bar) => Math.max(count, bar.lane + 1), 0);
    const itemsOf = (day: Day): ICalendarOccurrence[] => week.items[day] ?? [];
    const overflows = week.days.some((day) => laneCount + itemsOf(day).length > rows);
    const barRows = overflows ? Math.max(0, Math.min(laneCount, rows - 1)) : laneCount;
    const cells: Record<Day, ICalendarMonthCell> = {};
    week.days.forEach((day, index) => {
        const dayBars = week.bars.filter((bar) => bar.firstIndex <= index && index <= bar.lastIndex);
        const dayItems = itemsOf(day);
        const all = [...dayBars.map((bar) => bar.occurrence), ...dayItems].sort(compareOccurrences);
        const hiddenBars = dayBars.filter((bar) => bar.lane >= barRows).length;
        if (hiddenBars === 0 && dayItems.length <= rows - barRows) {
            cells[day] = { items: [...dayItems], hidden: 0, all };
            return;
        }
        // this day overflows: its last text row shows "+N"
        const shown = Math.max(0, rows - 1 - barRows);
        cells[day] = {
            items: dayItems.slice(0, shown),
            hidden: hiddenBars + Math.max(0, dayItems.length - shown),
            all,
        };
    });
    return { barRows, bars: week.bars.filter((bar) => bar.lane < barRows), cells };
}
