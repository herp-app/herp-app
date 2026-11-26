import type { CalendarMode, IValues } from "herp-types";
import type { Day } from "herp-times";

/**
 * @file The shared types of the calendar view (plan 5, stage F). The setup is the view config read
 * against the entity: field keys instead of field objects, and every default filled in. An
 * occurrence is one entry in the shown window, with its moments and its local times in the display
 * zone. The layout modules work only on these types and on the display zone they get as a
 * parameter, never on the zone of the browser or the process. No React here.
 */

export type CalendarDateFieldType = "date" | "dateOnly";

/** The time of an entry comes from one dateRange field. */
export interface ICalendarRangeTime {
    kind: "range";
    /** The key of the dateRange field in the records. Its filter paths are `<key>.start` etc. */
    key: string;
}

/** The time of an entry comes from single date fields. */
export interface ICalendarFieldsTime {
    kind: "fields";
    startKey: string;
    startType: CalendarDateFieldType;
    endKey?: string;
    endType?: CalendarDateFieldType;
    /** The end field may be empty, so an entry with an empty end gets the default duration. */
    endOptional?: boolean;
    /** Minutes of an entry without an end, CALENDAR_DEFAULT_DURATION_MINUTES when the view sets none. */
    defaultDuration: number;
    /** A boolean field. True shows an entry of a date start as all day (its day in the display zone). */
    allDayKey?: string;
}

export type ICalendarTime = ICalendarRangeTime | ICalendarFieldsTime;

/** The calendar config of a view read against its entity, with every default filled in. */
export interface ICalendarSetup {
    time: ICalendarTime;
    /** The title template with pills. Without it an entry shows the label of its record. */
    title?: string;
    /** The key of the enumeration field whose item colour an entry takes. */
    colorKey?: string;
    /** A fixed colour (accent name or colour value). */
    colorToken?: string;
    /** The modes the switch offers, in the order of CALENDAR_MODES. Never empty. */
    modes: Array<CalendarMode>;
    /** One of `modes`. */
    defaultMode: CalendarMode;
    /** ISO weekday 1 (Monday) to 7 (Sunday). */
    firstDayOfWeek: number;
    /** Minutes, any whole number from 1; the designer offers CALENDAR_SLOT_MINUTES. */
    slotMinutes: number;
    /** Minutes, any whole number from 1; the designer offers CALENDAR_SNAP_MINUTES. */
    snapMinutes: number;
    /** 0 to 23, below dayEndHour. */
    dayStartHour: number;
    /** 1 to 24, above dayStartHour. */
    dayEndHour: number;
    hideWeekends: boolean;
    /** False: no drag, no resize, no create. */
    editable: boolean;
}

/** One entry in the shown window. */
export interface ICalendarOccurrence {
    /** Unique in the view: the hid of the record (later with the item and the recurrence id). */
    id: string;
    /** The hid of the record. */
    hid: string;
    record: IValues;
    /** The moments of the entry. For all day the start of its first day and of the day after its last day, in the display zone. */
    start: Date;
    end: Date;
    /** Local times in the display zone ("YYYY-MM-DDTHH:mm[:ss]"). For all day the days, the end is the day after the last day. */
    startLocal: string;
    endLocal: string;
    allDay: boolean;
    /** The own zone of a dateRange entry when it is not the display zone. The tooltip shows its local time too. */
    timeZone?: string;
    /** The record matches the background filter: it lies as a band behind the other entries. */
    background: boolean;
}

/** The part of a timed entry on one shown day, in wall minutes of the display zone. */
export interface ICalendarSegment {
    occurrence: ICalendarOccurrence;
    day: Day;
    /** Minutes since midnight of the day, 0 to 1440. */
    startMinute: number;
    /** Minutes since midnight of the day, above startMinute, at most 1440 (the next midnight). */
    endMinute: number;
    /** The entry began on an earlier day. */
    continuesBefore: boolean;
    /** The entry goes on after this day. */
    continuesAfter: boolean;
}

/** A segment with its place among the overlapping segments of its day. */
export interface ICalendarPlacedSegment extends ICalendarSegment {
    /** 0-based column inside its cluster. */
    column: number;
    /** The number of columns of its cluster. */
    columns: number;
    /** How many columns it covers, at least 1. It grows to the right while the columns there are free. */
    span: number;
}

/** An all-day entry, or one of 24 hours and more, as a bar over the shown days. */
export interface ICalendarBar {
    occurrence: ICalendarOccurrence;
    /** Index of the first and the last shown day it covers. */
    firstIndex: number;
    lastIndex: number;
    /** It began before the first shown day, or goes on after the last shown day. */
    continuesBefore: boolean;
    continuesAfter: boolean;
}

/** A bar with its lane (row) in the band. */
export interface ICalendarPlacedBar extends ICalendarBar {
    /** 0-based lane. */
    lane: number;
}

/** The hid of the draft entry that shows while a new entry is pulled open or its create form is open. */
export const CALENDAR_DRAFT_HID = "Draft.calendar";
