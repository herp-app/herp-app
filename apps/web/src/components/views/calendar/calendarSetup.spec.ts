import type { IEntity, IField, IViewCalendar } from "herp-types";
import { CALENDAR_MODES } from "herp-types";
import { describe, expect, it } from "vitest";
import { calendarSetupOf } from "./calendarSetup";

/**
 * @file Unit tests of how a calendar reads its view config against the entity. A field in the config
 * is a loaded object or a typed hid, and both are found in the entity. A wrong time setup gives no
 * setup at all, so the view shows a hint and loads nothing. All other settings get a sensible value,
 * also when the yml holds a wrong one.
 */

const field = (hid: string, name: string, fieldType: string, optional?: boolean): IField => ({
    _hid: hid, type: "field", fieldType, bundle: "test", name, label: name, ...(optional === undefined ? {} : { optional }),
});

const when = field("Field__dateRange.a1", "when", "dateRange");
const begin = field("Field__date.a2", "begin", "date");
const finish = field("Field__date.a3", "finish", "date", true);
const finishRequired = field("Field__date.a4", "finishRequired", "date");
const lastDay = field("Field__dateOnly.a5", "lastDay", "dateOnly", true);
const firstDay = field("Field__dateOnly.a6", "firstDay", "dateOnly");
const wholeDay = field("Field__boolean.a7", "wholeDay", "boolean");
const status = field("Field__enumeration.a8", "status", "enumeration");
const note = field("Field__string.a9", "note", "string");

const entity: Pick<IEntity, "fields"> = {
    fields: { when, begin, finish, finishRequired, lastDay, firstDay, wholeDay, status, note },
};

/** A config from yml can hold anything, so the tests build it from plain values. */
const calendarOf = (value: Record<string, unknown>): IViewCalendar => value as unknown as IViewCalendar;

const rangeCalendar = (extra: Record<string, unknown> = {}): IViewCalendar =>
    calendarOf({ time: { range: { field: when } }, ...extra });

describe("calendarSetupOf: time", () => {
    it("gives nothing without a calendar or without a time", () => {
        expect(calendarSetupOf(entity, undefined)).toBeUndefined();
        expect(calendarSetupOf(entity, calendarOf({}))).toBeUndefined();
        expect(calendarSetupOf(entity, calendarOf({ time: {} }))).toBeUndefined();
    });

    it("reads a dateRange field as object or as hid", () => {
        expect(calendarSetupOf(entity, rangeCalendar())?.time).toEqual({ kind: "range", key: "when" });
        const byHid = calendarOf({ time: { range: { field: "Field__dateRange.a1" } } });
        expect(calendarSetupOf(entity, byHid)?.time).toEqual({ kind: "range", key: "when" });
    });

    it("gives nothing for a range field of another type or not in the entity", () => {
        expect(calendarSetupOf(entity, calendarOf({ time: { range: { field: begin } } }))).toBeUndefined();
        expect(calendarSetupOf(entity, calendarOf({ time: { range: { field: "Field__dateRange.ff" } } }))).toBeUndefined();
        expect(calendarSetupOf(entity, calendarOf({ time: { range: {} } }))).toBeUndefined();
        expect(calendarSetupOf(undefined, calendarOf({ time: { range: { field: "Field__dateRange.a1" } } }))).toBeUndefined();
    });

    it("reads a start field alone with the default duration", () => {
        const setup = calendarSetupOf(entity, calendarOf({ time: { fields: { start: begin } } }));
        expect(setup?.time).toEqual({ kind: "fields", startKey: "begin", startType: "date", defaultDuration: 60 });
    });

    it("reads start, end and all day fields", () => {
        const setup = calendarSetupOf(entity, calendarOf({
            time: { fields: { start: begin, end: finish, allDay: wholeDay, defaultDuration: 30 } },
        }));
        expect(setup?.time).toEqual({
            kind: "fields",
            startKey: "begin",
            startType: "date",
            endKey: "finish",
            endType: "date",
            endOptional: true,
            defaultDuration: 30,
            allDayKey: "wholeDay",
        });
    });

    it("reads dateOnly fields by hid", () => {
        const setup = calendarSetupOf(entity, calendarOf({
            time: { fields: { start: "Field__dateOnly.a6", end: "Field__dateOnly.a5" } },
        }));
        expect(setup?.time).toEqual({
            kind: "fields", startKey: "firstDay", startType: "dateOnly", endKey: "lastDay", endType: "dateOnly", endOptional: true, defaultDuration: 60,
        });
    });

    it("marks a required end field as not optional", () => {
        const setup = calendarSetupOf(entity, calendarOf({ time: { fields: { start: begin, end: finishRequired } } }));
        expect(setup?.time).toMatchObject({ endKey: "finishRequired", endOptional: false });
    });

    it("treats an end field as optional when only its hid is known", () => {
        const flat = { fields: { begin: "Field__date.a2", finish: "Field__date.a4" } as unknown as IEntity["fields"] };
        const setup = calendarSetupOf(flat, calendarOf({ time: { fields: { start: "Field__date.a2", end: "Field__date.a4" } } }));
        expect(setup?.time).toMatchObject({ startKey: "begin", endKey: "finish", endType: "date", endOptional: true });
    });

    it("gives nothing for a start, end or all day field of a wrong type or not in the entity", () => {
        const fieldsOf = (fields: Record<string, unknown>) => calendarSetupOf(entity, calendarOf({ time: { fields } }));
        expect(fieldsOf({})).toBeUndefined();
        expect(fieldsOf({ start: note })).toBeUndefined();
        expect(fieldsOf({ start: when })).toBeUndefined();
        expect(fieldsOf({ start: "Field__date.ff" })).toBeUndefined();
        expect(fieldsOf({ start: begin, end: note })).toBeUndefined();
        expect(fieldsOf({ start: begin, end: "Field__date.ff" })).toBeUndefined();
        expect(fieldsOf({ start: begin, allDay: status })).toBeUndefined();
        expect(fieldsOf({ start: begin, allDay: "Field__boolean.ff" })).toBeUndefined();
    });

    it("takes the default duration when the config has no positive number", () => {
        const durationOf = (defaultDuration: unknown) => {
            const setup = calendarSetupOf(entity, calendarOf({ time: { fields: { start: begin, defaultDuration } } }));
            return setup?.time.kind === "fields" ? setup.time.defaultDuration : undefined;
        };
        expect(durationOf(90)).toBe(90);
        expect(durationOf(2880)).toBe(2880);
        expect(durationOf(0)).toBe(60);
        expect(durationOf(-30)).toBe(60);
        expect(durationOf(Number.NaN)).toBe(60);
        expect(durationOf(Number.POSITIVE_INFINITY)).toBe(60);
        expect(durationOf("30")).toBe(60);
        expect(durationOf(undefined)).toBe(60);
    });
});

describe("calendarSetupOf: other settings", () => {
    it("fills every default", () => {
        expect(calendarSetupOf(entity, rangeCalendar())).toEqual({
            time: { kind: "range", key: "when" },
            modes: [...CALENDAR_MODES],
            defaultMode: "week",
            firstDayOfWeek: 1,
            slotMinutes: 30,
            snapMinutes: 15,
            dayStartHour: 7,
            dayEndHour: 19,
            hideWeekends: false,
            editable: true,
        });
    });

    it("reads the colour from an enumeration field or a token", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ color: { field: status } }))?.colorKey).toBe("status");
        expect(calendarSetupOf(entity, rangeCalendar({ color: { field: "Field__enumeration.a8" } }))?.colorKey).toBe("status");
        expect(calendarSetupOf(entity, rangeCalendar({ color: { token: "teal" } }))?.colorToken).toBe("teal");
    });

    it("drops a colour field of another type or not in the entity, and an empty token", () => {
        const wrong = calendarSetupOf(entity, rangeCalendar({ color: { field: note } }));
        expect(wrong).toBeDefined();
        expect(wrong?.colorKey).toBeUndefined();
        expect(calendarSetupOf(entity, rangeCalendar({ color: { field: "Field__enumeration.ff" } }))?.colorKey).toBeUndefined();
        expect(calendarSetupOf(entity, rangeCalendar({ color: { token: "" } }))?.colorToken).toBeUndefined();
    });

    it("keeps a title only when it has text", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ title: "{{context(title)}}" }))?.title).toBe("{{context(title)}}");
        expect(calendarSetupOf(entity, rangeCalendar({ title: "" }))?.title).toBeUndefined();
        expect(calendarSetupOf(entity, rangeCalendar({ title: "   " }))?.title).toBeUndefined();
    });

    it("keeps only known modes in the order of the switch", () => {
        const setup = calendarSetupOf(entity, rangeCalendar({ modes: ["agenda", "year", "month", "month"] }));
        expect(setup?.modes).toEqual(["month", "agenda"]);
        expect(setup?.defaultMode).toBe("month");
    });

    it("offers all modes when the list is empty or has no known mode", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ modes: [] }))?.modes).toEqual([...CALENDAR_MODES]);
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["year"] }))?.modes).toEqual([...CALENDAR_MODES]);
        expect(calendarSetupOf(entity, rangeCalendar({ modes: "week" }))?.modes).toEqual([...CALENDAR_MODES]);
    });

    it("takes the first offered mode when the default mode is set but not offered", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["day", "agenda"], defaultMode: "agenda" }))?.defaultMode).toBe("agenda");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["day", "agenda"], defaultMode: "month" }))?.defaultMode).toBe("day");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["month", "week"], defaultMode: "day" }))?.defaultMode).toBe("month");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["week", "month"], defaultMode: "day" }))?.defaultMode).toBe("month");
        expect(calendarSetupOf(entity, rangeCalendar({ defaultMode: "day" }))?.defaultMode).toBe("day");
        expect(calendarSetupOf(entity, rangeCalendar({ defaultMode: "year" }))?.defaultMode).toBe("month");
    });

    it("takes week when the default mode is not set and week is offered, else the first offered mode", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["month", "week"] }))?.defaultMode).toBe("week");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["week", "day"] }))?.defaultMode).toBe("week");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["agenda", "day"] }))?.defaultMode).toBe("day");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["month", "week"], defaultMode: null }))?.defaultMode).toBe("week");
        expect(calendarSetupOf(entity, rangeCalendar({ modes: ["month", "week"], defaultMode: "" }))?.defaultMode).toBe("week");
    });

    it("reads the first day of the week as ISO weekday, Monday else", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ firstDayOfWeek: 7 }))?.firstDayOfWeek).toBe(7);
        expect(calendarSetupOf(entity, rangeCalendar({ firstDayOfWeek: 0 }))?.firstDayOfWeek).toBe(1);
        expect(calendarSetupOf(entity, rangeCalendar({ firstDayOfWeek: 8 }))?.firstDayOfWeek).toBe(1);
        expect(calendarSetupOf(entity, rangeCalendar({ firstDayOfWeek: 2.5 }))?.firstDayOfWeek).toBe(1);
    });

    it("takes any whole number of slot minutes from 1 to 240, the yml may go past the designer", () => {
        const slotOf = (slotMinutes: unknown) => calendarSetupOf(entity, rangeCalendar({ slotMinutes }))?.slotMinutes;
        expect(slotOf(15)).toBe(15);
        expect(slotOf(60)).toBe(60);
        expect(slotOf(20)).toBe(20);
        expect(slotOf(45)).toBe(45);
        expect(slotOf(1)).toBe(1);
        expect(slotOf(240)).toBe(240);
    });

    it("takes the default slot minutes for a broken, too large or not whole number", () => {
        const slotOf = (slotMinutes: unknown) => calendarSetupOf(entity, rangeCalendar({ slotMinutes }))?.slotMinutes;
        expect(slotOf(241)).toBe(30);
        expect(slotOf(22.5)).toBe(30);
        expect(slotOf(0)).toBe(30);
        expect(slotOf(-15)).toBe(30);
        expect(slotOf(Number.NaN)).toBe(30);
        expect(slotOf(Number.POSITIVE_INFINITY)).toBe(30);
        expect(slotOf("15")).toBe(30);
        expect(slotOf(undefined)).toBe(30);
    });

    it("takes any whole number of snap minutes from 1 to 120, else the default", () => {
        const snapOf = (snapMinutes: unknown) => calendarSetupOf(entity, rangeCalendar({ snapMinutes }))?.snapMinutes;
        expect(snapOf(5)).toBe(5);
        expect(snapOf(1)).toBe(1);
        expect(snapOf(7)).toBe(7);
        expect(snapOf(60)).toBe(60);
        expect(snapOf(120)).toBe(120);
        expect(snapOf(121)).toBe(15);
        expect(snapOf(7.5)).toBe(15);
        expect(snapOf(undefined)).toBe(15);
        expect(snapOf(0)).toBe(15);
        expect(snapOf(-5)).toBe(15);
        expect(snapOf("10")).toBe(15);
    });

    it("clamps the hours of the day to 0 to 24", () => {
        const hoursOf = (dayStartHour: unknown, dayEndHour: unknown) => {
            const setup = calendarSetupOf(entity, rangeCalendar({ dayStartHour, dayEndHour }));
            return [setup?.dayStartHour, setup?.dayEndHour];
        };
        expect(hoursOf(6, 20)).toEqual([6, 20]);
        expect(hoursOf(0, 24)).toEqual([0, 24]);
        expect(hoursOf(-3, 30)).toEqual([0, 24]);
        expect(hoursOf(8, undefined)).toEqual([8, 19]);
        expect(hoursOf(undefined, 17)).toEqual([7, 17]);
    });

    it("takes the default hours for a wrong value or when the start is not before the end", () => {
        const hoursOf = (dayStartHour: unknown, dayEndHour: unknown) => {
            const setup = calendarSetupOf(entity, rangeCalendar({ dayStartHour, dayEndHour }));
            return [setup?.dayStartHour, setup?.dayEndHour];
        };
        expect(hoursOf(7.5, 18)).toEqual([7, 18]);
        expect(hoursOf("8", "18")).toEqual([7, 19]);
        expect(hoursOf(12, 12)).toEqual([7, 19]);
        expect(hoursOf(18, 8)).toEqual([7, 19]);
        expect(hoursOf(20, undefined)).toEqual([7, 19]);
        expect(hoursOf(30, 40)).toEqual([7, 19]);
    });

    it("hides weekends only for true and is editable unless it is false", () => {
        expect(calendarSetupOf(entity, rangeCalendar({ hideWeekends: true }))?.hideWeekends).toBe(true);
        expect(calendarSetupOf(entity, rangeCalendar({ hideWeekends: "yes" }))?.hideWeekends).toBe(false);
        expect(calendarSetupOf(entity, rangeCalendar({ editable: false }))?.editable).toBe(false);
        expect(calendarSetupOf(entity, rangeCalendar({ editable: true }))?.editable).toBe(true);
    });
});
