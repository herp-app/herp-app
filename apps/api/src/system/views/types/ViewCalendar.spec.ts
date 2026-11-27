import type { IValues } from "../../fields/BaseCollection.js";
import type { ISchema } from "../../schemas/ISchema.js";
import Schema from "../../schemas/Schema.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import { calendarSchema } from "./ViewCalendar.js";

/**
 * @file Specs of the calendar view type schema. The time of an entry is a block with exactly one
 * kind: one dateRange field, or single date fields (start, end, default duration, all day). Field
 * references keep their typed hid (Field__dateRange.<hex>), a field of another type is refused and
 * never rewritten. The modes, the grid steps and the visible hours are checked. An update (the
 * designer save) keeps a key it does not get, clears a key it gets as null (a reference also as an
 * empty text), and a block it gets with another kind keeps only that kind (calendar editor, F4).
 */

const RANGE = "Field__dateRange.6b069d1ad1c7c78ca9461b5d";
const DATE = "Field__date.6b069d1aba46b93cae9391a1";
const DATE_END = "Field__date.6b069d1aed9697ae7f6b9aa6";
const DATE_ONLY = "Field__dateOnly.6b069d1aeacc2fc2650c8458";
const ALL_DAY = "Field__boolean.6b069d1a32ff894329aec558";
const STATUS = "Field__enumeration.6b069d1b12ebd61f0ebee9a0";
const STRING = "Field__string.6b069d1be4cf5ccf84164170";
const DISPLAY = "Display.6b069d1bac1ad9061f65fc36";
const MENU = "Menu.6b069d1b9336d0db2d7c6efd";
const FORM = "Form.6b069d1be82cec563b2fc717";

const schema = () => new Schema("CalendarSpec").load({ calendar: calendarSchema } as ISchema);

const build = (calendar: Record<string, unknown>, validationMode: ValidationMode = ValidationMode.create) =>
    schema().build({ calendar } as IValues, undefined, { validationMode }).values.calendar as Record<string, unknown>;

const withRange = { time: { range: { field: RANGE } } };

/** The calendar after an update of the stored one with the sent keys, like the designer save. */
const update = (stored: Record<string, unknown>, sent: Record<string, unknown>) =>
    schema().build({ calendar: sent } as IValues, { calendar: stored } as IValues, { validationMode: ValidationMode.update }).values.calendar as Record<string, unknown>;

const STORED = {
    time: { range: { field: RANGE } },
    title: "{{context(referencedContent:/title)}}",
    display: DISPLAY,
    color: { field: STATUS },
    background: { filter: "{\"kind\":{\"$eq\":\"shift\"}}" },
    createAction: MENU,
    editForm: FORM,
    itemActions: [MENU],
    modes: ["week", "month"],
    defaultMode: "month",
    firstDayOfWeek: 7,
    slotMinutes: 20,
    dayStartHour: 6,
    hideWeekends: true,
};

describe("calendar view type schema", () => {

    it("takes a dateRange field as the time and keeps its typed hid", () => {
        expect(build(withRange).time).toEqual({ range: { field: RANGE } });
    });

    it("takes single date fields with an end, a default duration and an all-day field", () => {
        const time = { fields: { start: DATE, end: DATE_END, defaultDuration: 30, allDay: ALL_DAY } };
        expect(build({ time }).time).toEqual(time);
    });

    it("takes a dateOnly start without an end", () => {
        expect(build({ time: { fields: { start: DATE_ONLY } } }).time).toEqual({ fields: { start: DATE_ONLY } });
    });

    it("refuses a time with both kinds", () => {
        expect(() => build({ time: { range: { field: RANGE }, fields: { start: DATE } } })).toThrow();
    });

    it("refuses a calendar without a time", () => {
        expect(() => build({ display: DISPLAY })).toThrow();
    });

    it.each<[string, Record<string, unknown>]>([
        ["range field that is no dateRange", { time: { range: { field: DATE } } }],
        ["start field that is no date", { time: { fields: { start: STRING } } }],
        ["end field that is no date", { time: { fields: { start: DATE, end: RANGE } } }],
        ["all-day field that is no boolean", { time: { fields: { start: DATE, allDay: STRING } } }],
        ["colour field that is no enumeration", { ...withRange, color: { field: STRING } }],
    ])("refuses a %s instead of rewriting its hid", (_name, calendar) => {
        expect(() => build(calendar)).toThrow();
    });

    it("refuses a field of another type also when the designer saves", () => {
        expect(() => build({ time: { range: { field: DATE } } }, ValidationMode.update)).toThrow();
    });

    it("takes a colour as a token or as an enumeration field, not both", () => {
        expect(build({ ...withRange, color: { token: "teal" } }).color).toEqual({ token: "teal" });
        expect(build({ ...withRange, color: { field: STATUS } }).color).toEqual({ field: STATUS });
        expect(() => build({ ...withRange, color: { token: "teal", field: STATUS } })).toThrow();
    });

    it("keeps the title, the display, the background filter and the actions", () => {
        const calendar = build({
            ...withRange,
            title: "{{context(referencedContent:/title)}}",
            display: DISPLAY,
            background: { filter: "{\"kind\":{\"$eq\":\"shift\"}}" },
            editable: false,
            createAction: MENU,
            editForm: FORM,
            itemActions: [MENU],
        });
        expect(calendar).toMatchObject({
            title: "{{context(referencedContent:/title)}}",
            display: DISPLAY,
            background: { filter: "{\"kind\":{\"$eq\":\"shift\"}}" },
            editable: false,
            createAction: MENU,
            editForm: FORM,
            itemActions: [MENU],
        });
    });

    it("takes the modes and a default mode", () => {
        const calendar = build({ ...withRange, modes: ["week", "month", "agenda"], defaultMode: "month" });
        expect(calendar.modes).toEqual(["week", "month", "agenda"]);
        expect(calendar.defaultMode).toBe("month");
    });

    it("refuses an unknown mode", () => {
        expect(() => build({ ...withRange, modes: ["year"] })).toThrow();
        expect(() => build({ ...withRange, defaultMode: "resource" })).toThrow();
    });

    it("checks the first day of the week, the visible hours and the default duration", () => {
        expect(build({ ...withRange, firstDayOfWeek: 7, dayStartHour: 0, dayEndHour: 24 })).toMatchObject({ firstDayOfWeek: 7, dayStartHour: 0, dayEndHour: 24 });
        expect(() => build({ ...withRange, firstDayOfWeek: 8 })).toThrow();
        expect(() => build({ ...withRange, dayEndHour: 25 })).toThrow();
        expect(() => build({ time: { fields: { start: DATE, defaultDuration: 0 } } })).toThrow();
    });

    it("keeps a grid step a yml sets, the web rounds it to an allowed one", () => {
        expect(build({ ...withRange, slotMinutes: 20, snapMinutes: 7 })).toMatchObject({ slotMinutes: 20, snapMinutes: 7 });
    });

    describe("update", () => {
        it("keeps every key it does not get, also the title with pills", () => {
            expect(update(STORED, { hideWeekends: false })).toEqual({ ...STORED, hideWeekends: false });
        });

        it("keeps the title with pills when the designer sends the whole calendar", () => {
            expect(update(STORED, { ...STORED, hideWeekends: false }).title).toBe(STORED.title);
        });

        it("keeps only the single fields when the time switches from the range, and drops their null keys", () => {
            const next = update(STORED, { ...STORED, time: { fields: { start: DATE, end: null, defaultDuration: null, allDay: null } } });
            expect(next.time).toEqual({ fields: { start: DATE } });
        });

        it("keeps only the range when the time switches from the single fields", () => {
            const stored = { ...STORED, time: { fields: { start: DATE, end: DATE_END, defaultDuration: 30, allDay: ALL_DAY } } };
            expect(update(stored, { ...stored, time: { range: { field: RANGE } } }).time).toEqual({ range: { field: RANGE } });
        });

        it("clears a key of the single fields it gets as null", () => {
            const stored = { ...STORED, time: { fields: { start: DATE, end: DATE_END, defaultDuration: 30, allDay: ALL_DAY } } };
            const next = update(stored, { time: { fields: { start: DATE, end: null, defaultDuration: null, allDay: ALL_DAY } } });
            expect(next.time).toEqual({ fields: { start: DATE, allDay: ALL_DAY } });
        });

        it("keeps only the token when the colour switches from the field, and only the field the other way", () => {
            expect(update(STORED, { color: { token: "teal" } }).color).toEqual({ token: "teal" });
            expect(update({ ...STORED, color: { token: "teal" } }, { color: { field: STATUS } }).color).toEqual({ field: STATUS });
        });

        it.each(["title", "color", "background", "modes", "defaultMode", "firstDayOfWeek", "slotMinutes", "dayStartHour"])("clears %s it gets as null", (key) => {
            expect(update(STORED, { [key]: null })).not.toHaveProperty(key);
        });

        it.each(["display", "createAction", "editForm"])("clears the reference %s it gets as an empty text", (key) => {
            expect(update(STORED, { [key]: "" })[key]).toBeFalsy();
        });
    });
});
