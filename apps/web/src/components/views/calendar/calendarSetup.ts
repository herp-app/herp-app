import {
    CALENDAR_DEFAULT_DAY_END_HOUR,
    CALENDAR_DEFAULT_DAY_START_HOUR,
    CALENDAR_DEFAULT_DURATION_MINUTES,
    CALENDAR_DEFAULT_MODE,
    CALENDAR_DEFAULT_SLOT_MINUTES,
    CALENDAR_DEFAULT_SNAP_MINUTES,
    CALENDAR_MODES,
    type CalendarMode,
    type IEntity,
    type IViewCalendar,
} from "herp-types";
import { plannerFieldOf, type IPlannerField } from "../planner/plannerKeys";
import { isoWeekdayOr } from "../time/viewDays";
import type { CalendarDateFieldType, ICalendarFieldsTime, ICalendarSetup, ICalendarTime } from "./calendarTypes";

/**
 * @file Reads the calendar config of a view against its entity. A field in the config is a loaded
 * object or a typed hid, both are found in the entity like in the planner. The result has field keys
 * instead of field objects and every default filled in. When the time can not work (no time, a field
 * not in the entity or of a wrong type) there is no setup, so the view shows a hint and loads
 * nothing. All other wrong values in a yml get a sensible value instead of an error. A yml may set
 * slot and snap minutes the designer does not offer, so they are only checked, not rounded. No React here.
 */

type EntityFields = Partial<Pick<IEntity, "fields">> | undefined;

const MAX_HOUR = 24;
/** The most slot minutes a yml may set. The designer offers only CALENDAR_SLOT_MINUTES. */
const MAX_SLOT_MINUTES = 240;
/** The most snap minutes a yml may set. The designer offers only CALENDAR_SNAP_MINUTES. */
const MAX_SNAP_MINUTES = 120;

function isDateType(fieldType: string | undefined): fieldType is CalendarDateFieldType {
    return fieldType === "date" || fieldType === "dateOnly";
}

/** The field when the entity has it and it is of one of the types, else undefined. */
function typedFieldOf(entity: EntityFields, ref: unknown, types: ReadonlyArray<string>): IPlannerField | undefined {
    if (!ref) return undefined;
    const found = plannerFieldOf(entity, ref);
    return found?.fieldType && types.includes(found.fieldType) ? found : undefined;
}

/** A config block from a yml, read as plain object, or undefined when it is none. */
function blockOf(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function rangeTimeOf(entity: EntityFields, range: Record<string, unknown>): ICalendarTime | undefined {
    const field = typedFieldOf(entity, range.field, ["dateRange"]);
    return field ? { kind: "range", key: field.key } : undefined;
}

function fieldsTimeOf(entity: EntityFields, fields: Record<string, unknown>): ICalendarTime | undefined {
    const start = plannerFieldOf(entity, fields.start);
    if (!start || !isDateType(start.fieldType)) return undefined;
    const defaultDuration = isFiniteNumber(fields.defaultDuration) && fields.defaultDuration > 0
        ? fields.defaultDuration
        : CALENDAR_DEFAULT_DURATION_MINUTES;
    const time: ICalendarFieldsTime = { kind: "fields", startKey: start.key, startType: start.fieldType, defaultDuration };
    if (fields.end) {
        const end = plannerFieldOf(entity, fields.end);
        if (!end || !isDateType(end.fieldType)) return undefined;
        time.endKey = end.key;
        time.endType = end.fieldType;
        // without the field object we can not know, so an empty end is allowed
        time.endOptional = end.field ? end.field.optional === true : true;
    }
    if (fields.allDay) {
        const allDay = typedFieldOf(entity, fields.allDay, ["boolean"]);
        if (!allDay) return undefined;
        time.allDayKey = allDay.key;
    }
    return time;
}

/** The time of the entries. A range wins when a yml holds both kinds. */
function timeOf(entity: EntityFields, time: unknown): ICalendarTime | undefined {
    const block = blockOf(time);
    const range = blockOf(block?.range);
    if (range) return rangeTimeOf(entity, range);
    const fields = blockOf(block?.fields);
    return fields ? fieldsTimeOf(entity, fields) : undefined;
}

/** The known modes in the order of the switch, all modes when none is known. */
function modesOf(modes: unknown): Array<CalendarMode> {
    const listed: ReadonlyArray<unknown> = Array.isArray(modes) ? modes : [];
    const known = CALENDAR_MODES.filter((mode) => listed.includes(mode));
    return known.length > 0 ? known : [...CALENDAR_MODES];
}

/**
 * The mode the calendar opens in. A set mode that is not offered gives the first offered mode. No
 * set mode gives week when it is offered, else the first offered mode as well.
 */
function defaultModeOf(defaultMode: unknown, modes: Array<CalendarMode>): CalendarMode {
    const isSet = defaultMode !== undefined && defaultMode !== null && defaultMode !== "";
    if (!isSet) return modes.includes(CALENDAR_DEFAULT_MODE) ? CALENDAR_DEFAULT_MODE : modes[0];
    return modes.find((mode) => mode === defaultMode) ?? modes[0];
}

/**
 * A whole number of minutes from 1 to max, the fallback else. A yml may set values the designer
 * does not offer, so the value is not rounded to the designer list.
 */
function minutesOf(value: unknown, max: number, fallback: number): number {
    return Number.isInteger(value) && (value as number) > 0 && (value as number) <= max ? value as number : fallback;
}

function hourOf(value: unknown, fallback: number): number {
    if (!Number.isInteger(value)) return fallback;
    return Math.min(MAX_HOUR, Math.max(0, value as number));
}

function colorOf(entity: EntityFields, color: unknown): Pick<ICalendarSetup, "colorKey" | "colorToken"> {
    const block = blockOf(color);
    if (!block) return {};
    if (block.field) {
        const field = typedFieldOf(entity, block.field, ["enumeration"]);
        return field ? { colorKey: field.key } : {};
    }
    return typeof block.token === "string" && block.token.trim() ? { colorToken: block.token } : {};
}

/** The calendar setup of a view, or undefined when the calendar can not work. */
export function calendarSetupOf(entity: EntityFields, calendar: IViewCalendar | undefined): ICalendarSetup | undefined {
    if (!calendar) return undefined;
    const time = timeOf(entity, calendar.time);
    if (!time) return undefined;
    const modes = modesOf(calendar.modes);
    let dayStartHour = hourOf(calendar.dayStartHour, CALENDAR_DEFAULT_DAY_START_HOUR);
    let dayEndHour = hourOf(calendar.dayEndHour, CALENDAR_DEFAULT_DAY_END_HOUR);
    if (dayStartHour >= dayEndHour) {
        dayStartHour = CALENDAR_DEFAULT_DAY_START_HOUR;
        dayEndHour = CALENDAR_DEFAULT_DAY_END_HOUR;
    }
    const title = typeof calendar.title === "string" && calendar.title.trim() ? calendar.title : undefined;
    return {
        time,
        ...(title ? { title } : {}),
        ...colorOf(entity, calendar.color),
        modes,
        defaultMode: defaultModeOf(calendar.defaultMode, modes),
        firstDayOfWeek: isoWeekdayOr(calendar.firstDayOfWeek, 1),
        slotMinutes: minutesOf(calendar.slotMinutes, MAX_SLOT_MINUTES, CALENDAR_DEFAULT_SLOT_MINUTES),
        snapMinutes: minutesOf(calendar.snapMinutes, MAX_SNAP_MINUTES, CALENDAR_DEFAULT_SNAP_MINUTES),
        dayStartHour,
        dayEndHour,
        hideWeekends: calendar.hideWeekends === true,
        editable: calendar.editable !== false,
    };
}
