import type { IEntity, IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { calendarFromFormValues, calendarToFormValues } from "./calendarFormValues";

/**
 * @file Tests of the mapping between viewType.calendar and the values of the calendar editor form.
 * The form holds hids, the configuration can hold loaded objects. A round trip without a change
 * gives no change. A change writes only the keys that changed and keeps the rest, also the item
 * actions and the settings. The api update keeps a key that is left out, so an emptied key is
 * written as null (a reference as an empty text, like the planner). A switched time or colour
 * block is written with its new kind only, the api then drops the old kind. Grid and snap minutes
 * from a yml that the form does not offer stay until the person picks a value.
 */

const ENTITY_HID = "Entity.6b083b9c0221c1d931f5c74e";
const WHEN_HID = "Field__dateRange.6b083b9c0dd843e5a53b49a6";
const START_HID = "Field__date.6b083b9c88d3ce1b6f10cc26";
const END_HID = "Field__dateOnly.6b083b9c157c85451dde64df";
const ALL_DAY_HID = "Field__boolean.6b083b9c4bf72ad2aef14df1";
const STATUS_HID = "Field__enumeration.6b083b9d68b67bf5fbcc428f";
const DISPLAY_HID = "Display.6b083b9d698fd33e2ccc88e1";
const FORM_HID = "Form.6b083b9dacf4ddf5acc8a18c";
const MENU_HID = "Menu.6b083b9d61b4d1ff927ae53f";
const ACTION_HID = "Menu.6b083b9dd85a44a203226788";
const OTHER_DISPLAY_HID = "Display.6b083b9e8458650159bb61ae";
const OTHER_WHEN_HID = "Field__dateRange.6b083b9ee6bc6740ef1ed51f";

function fieldOf(hid: string, name: string, fieldType: string): Record<string, unknown> {
    return { _hid: hid, type: "field", name, label: name, fieldType };
}

const WHEN = fieldOf(WHEN_HID, "when", "dateRange");
const START = fieldOf(START_HID, "start", "date");
const END = fieldOf(END_HID, "end", "dateOnly");
const ALL_DAY = fieldOf(ALL_DAY_HID, "allDay", "boolean");
const STATUS = fieldOf(STATUS_HID, "status", "enumeration");

const ENTITY = {
    _hid: ENTITY_HID,
    type: "entity",
    bundle: "Bundle.6b083b9e9adae96469939c27",
    name: "appointment",
    label: "Appointment",
    fields: { when: WHEN, start: START, end: END, allDay: ALL_DAY, status: STATUS },
} as unknown as IEntity;

const BACKGROUND = "{\"_hid\":\"\",\"fields\":{\"kind\":{\"$eq\":\"shift\"}}}";

/** A calendar as the api sends it: every reference is a loaded object. */
function loadedCalendar(): Record<string, unknown> {
    return {
        time: { range: { field: WHEN } },
        title: "{{context(referencedContent:/title)}}",
        display: { _hid: DISPLAY_HID, type: "display", name: "appointmentEntry" },
        color: { field: STATUS },
        background: { filter: BACKGROUND },
        editable: false,
        createAction: { _hid: MENU_HID, type: "menu", name: "addAppointment" },
        editForm: { _hid: FORM_HID, type: "form", name: "appointment" },
        itemActions: [{ _hid: ACTION_HID, type: "menu", name: "open" }],
        modes: ["week", "month", "agenda"],
        defaultMode: "month",
        firstDayOfWeek: 7,
        slotMinutes: 15,
        snapMinutes: 5,
        dayStartHour: 6,
        dayEndHour: 20,
        hideWeekends: true,
        settings: { disableFilter: true },
    };
}

/** The form values of loadedCalendar(). */
function loadedFormValues(): IValues {
    return {
        _hid: "",
        entity: ENTITY_HID,
        time: { range: { field: WHEN_HID } },
        title: "{{context(referencedContent:/title)}}",
        display: DISPLAY_HID,
        color: { field: STATUS_HID },
        background: { filter: BACKGROUND },
        editable: false,
        createAction: MENU_HID,
        editForm: FORM_HID,
        modes: ["week", "month", "agenda"],
        defaultMode: "month",
        firstDayOfWeek: "7",
        slotMinutes: "15",
        snapMinutes: "5",
        dayStartHour: 6,
        dayEndHour: 20,
        hideWeekends: true,
    } as unknown as IValues;
}

/** The form values with some keys changed, like the form sends them. */
function changed(patch: Record<string, unknown>): IValues {
    return { ...loadedFormValues(), ...patch } as unknown as IValues;
}

const FIELDS_TIME = { fields: { start: START, end: END, defaultDuration: 30, allDay: ALL_DAY } };
const FIELDS_TIME_FORM = { fields: { start: START_HID, end: END_HID, defaultDuration: 30, allDay: ALL_DAY_HID } };

describe("calendarToFormValues", () => {
    it("gives hids for every loaded reference and the hid of the view entity", () => {
        expect(calendarToFormValues(loadedCalendar(), ENTITY)).toEqual(loadedFormValues());
    });

    it("gives the same values for a calendar that holds hids", () => {
        const calendar = {
            ...loadedCalendar(),
            time: { range: { field: WHEN_HID } },
            display: DISPLAY_HID,
            color: { field: STATUS_HID },
            createAction: MENU_HID,
            editForm: FORM_HID,
        };

        expect(calendarToFormValues(calendar, ENTITY)).toEqual(loadedFormValues());
    });

    it("gives the single fields of the time with hids", () => {
        expect(calendarToFormValues({ time: FIELDS_TIME }, ENTITY).time).toEqual(FIELDS_TIME_FORM);
    });

    it("gives the range when a yml holds both kinds, like the calendar", () => {
        expect(calendarToFormValues({ time: { range: { field: WHEN }, fields: { start: START } } }, ENTITY).time)
            .toEqual({ range: { field: WHEN_HID } });
    });

    it("shows a new calendar as editable, without weekends hidden and with nothing else", () => {
        expect(calendarToFormValues({ settings: {} }, ENTITY)).toEqual({
            _hid: "",
            entity: ENTITY_HID,
            editable: true,
            hideWeekends: false,
        });
    });

    it("gives a fixed colour as its token", () => {
        expect(calendarToFormValues({ color: { token: "teal" } }, ENTITY).color).toEqual({ token: "teal" });
    });

    it("gives no grid or snap minutes the form does not offer", () => {
        const values = calendarToFormValues({ slotMinutes: 20, snapMinutes: 7 }, ENTITY);

        expect(values.slotMinutes).toBeUndefined();
        expect(values.snapMinutes).toBeUndefined();
    });

    it("gives no first day of the week for a number that is no day, and leaves out unknown modes", () => {
        const values = calendarToFormValues({ firstDayOfWeek: 8, modes: ["year", "day"], defaultMode: "year" }, ENTITY);

        expect(values.firstDayOfWeek).toBeUndefined();
        expect(values.modes).toEqual(["day"]);
        expect(values.defaultMode).toBeUndefined();
    });

    it("gives no entity without a view entity", () => {
        expect(calendarToFormValues({}, undefined)).toEqual({ _hid: "", editable: true, hideWeekends: false });
    });
});

describe("calendarFromFormValues", () => {
    it("gives no change for its own form values", () => {
        expect(calendarFromFormValues(loadedFormValues(), loadedCalendar(), ENTITY)).toBeUndefined();
        expect(calendarFromFormValues(calendarToFormValues({ settings: {} }, ENTITY), { settings: {} }, ENTITY)).toBeUndefined();
        const fields = { time: FIELDS_TIME };
        expect(calendarFromFormValues(calendarToFormValues(fields, ENTITY), fields, ENTITY)).toBeUndefined();
    });

    it("writes a changed reference as its hid and keeps every other key as it is", () => {
        const calendar = loadedCalendar();
        const next = calendarFromFormValues(changed({ display: OTHER_DISPLAY_HID }), calendar, ENTITY);

        expect(next).toEqual({ ...calendar, display: OTHER_DISPLAY_HID });
        // The loaded objects of the other keys stay the same objects.
        expect(next?.time).toBe(calendar.time);
        expect(next?.itemActions).toBe(calendar.itemActions);
        expect(next?.settings).toBe(calendar.settings);
    });

    it.each(["display", "createAction", "editForm"])("clears %s with an empty text", (key) => {
        expect(calendarFromFormValues(changed({ [key]: null }), loadedCalendar(), ENTITY)).toEqual({ ...loadedCalendar(), [key]: "" });
    });

    it.each([
        ["title"], ["modes"], ["defaultMode"], ["firstDayOfWeek"], ["slotMinutes"], ["snapMinutes"], ["dayStartHour"], ["dayEndHour"],
        ["color"], ["background"],
    ])("writes null for an emptied %s, so the save clears it", (key) => {
        expect(calendarFromFormValues(changed({ [key]: null }), loadedCalendar(), ENTITY)).toEqual({ ...loadedCalendar(), [key]: null });
    });

    it("writes null for an empty title and an empty background filter", () => {
        expect(calendarFromFormValues(changed({ title: "" }), loadedCalendar(), ENTITY)?.title).toBeNull();
        expect(calendarFromFormValues(changed({ background: { filter: "" } }), loadedCalendar(), ENTITY)?.background).toBeNull();
        expect(calendarFromFormValues(changed({ modes: [] }), loadedCalendar(), ENTITY)?.modes).toBeNull();
    });

    it("keeps a key the form did not send, for example while the field has an error", () => {
        const { display: _display, time: _time, slotMinutes: _slot, editable: _editable, ...withoutKeys } = loadedFormValues();

        expect(calendarFromFormValues(withoutKeys as IValues, loadedCalendar(), ENTITY)).toBeUndefined();
    });

    it("writes the numbers, the modes, the switches and the title", () => {
        const next = calendarFromFormValues(changed({
            title: "{{context(referencedContent:/name)}}",
            modes: ["day", "week"],
            defaultMode: "day",
            firstDayOfWeek: "1",
            slotMinutes: "60",
            snapMinutes: "30",
            dayStartHour: 0,
            dayEndHour: 24,
            editable: true,
            hideWeekends: false,
        }), loadedCalendar(), ENTITY);

        expect(next).toEqual({
            ...loadedCalendar(),
            title: "{{context(referencedContent:/name)}}",
            modes: ["day", "week"],
            defaultMode: "day",
            firstDayOfWeek: 1,
            slotMinutes: 60,
            snapMinutes: 30,
            dayStartHour: 0,
            dayEndHour: 24,
            editable: true,
            hideWeekends: false,
        });
    });

    it("keeps grid and snap minutes from a yml the form does not offer while the person does not pick a value", () => {
        const calendar = { ...loadedCalendar(), slotMinutes: 20, snapMinutes: 7 };
        const values = calendarToFormValues(calendar, ENTITY);

        expect(calendarFromFormValues({ ...values, title: "Other" } as unknown as IValues, calendar, ENTITY))
            .toEqual({ ...calendar, title: "Other" });
        expect(calendarFromFormValues({ ...values, slotMinutes: null, snapMinutes: null } as unknown as IValues, calendar, ENTITY)).toBeUndefined();
        expect(calendarFromFormValues({ ...values, slotMinutes: "30" } as unknown as IValues, calendar, ENTITY))
            .toEqual({ ...calendar, slotMinutes: 30 });
    });

    it("writes a changed date range field", () => {
        const next = calendarFromFormValues(changed({ time: { range: { field: OTHER_WHEN_HID } } }), loadedCalendar(), ENTITY);

        expect(next?.time).toEqual({ range: { field: OTHER_WHEN_HID } });
    });

    it("writes only the single fields when the time switches from the range, with null for their empty keys", () => {
        const next = calendarFromFormValues(changed({ time: { fields: { start: START_HID } } }), loadedCalendar(), ENTITY);

        expect(next?.time).toEqual({ fields: { start: START_HID, end: null, defaultDuration: null, allDay: null } });
    });

    it("writes only the range when the time switches from the single fields", () => {
        const calendar = { ...loadedCalendar(), time: FIELDS_TIME };

        const next = calendarFromFormValues({ ...calendarToFormValues(calendar, ENTITY), time: { range: { field: WHEN_HID } } } as unknown as IValues, calendar, ENTITY);

        expect(next?.time).toEqual({ range: { field: WHEN_HID } });
    });

    it("writes null for an emptied end, default duration and all-day field of the single fields", () => {
        const calendar = { ...loadedCalendar(), time: FIELDS_TIME };
        const values = calendarToFormValues(calendar, ENTITY);

        const next = calendarFromFormValues({ ...values, time: { fields: { start: START_HID, end: null, defaultDuration: null } } } as unknown as IValues, calendar, ENTITY);

        expect(next?.time).toEqual({ fields: { start: START_HID, end: null, defaultDuration: null, allDay: null } });
    });

    it("keeps the time when the form empties the whole block, a calendar can not be saved without it", () => {
        expect(calendarFromFormValues(changed({ time: null }), loadedCalendar(), ENTITY)).toBeUndefined();
    });

    it("writes only the token when the colour switches from the field, and only the field the other way", () => {
        expect(calendarFromFormValues(changed({ color: { token: "teal" } }), loadedCalendar(), ENTITY)?.color).toEqual({ token: "teal" });

        const calendar = { ...loadedCalendar(), color: { token: "teal" } };
        const values = calendarToFormValues(calendar, ENTITY);
        expect(calendarFromFormValues({ ...values, color: { field: STATUS_HID } } as unknown as IValues, calendar, ENTITY)?.color)
            .toEqual({ field: STATUS_HID });
    });

    it("writes null for a colour block whose picked kind has no value", () => {
        expect(calendarFromFormValues(changed({ color: { token: null } }), loadedCalendar(), ENTITY)?.color).toBeNull();
    });

    it("writes a changed background filter and keeps other keys of the background", () => {
        const calendar = { ...loadedCalendar(), background: { filter: BACKGROUND, later: "kept" } };
        const values = calendarToFormValues(calendar, ENTITY);

        const next = calendarFromFormValues({ ...values, background: { filter: "{\"_hid\":\"\",\"fields\":{}}" } } as unknown as IValues, calendar, ENTITY);

        expect(next?.background).toEqual({ filter: "{\"_hid\":\"\",\"fields\":{}}", later: "kept" });
    });

    it("gives no change for its own values after a change wrote null", () => {
        const first = calendarFromFormValues(changed({
            title: null, color: null, background: null, modes: null, slotMinutes: null, display: null,
            time: { fields: { start: START_HID } },
        }), loadedCalendar(), ENTITY) ?? {};

        expect(calendarFromFormValues(calendarToFormValues(first, ENTITY), first, ENTITY)).toBeUndefined();
    });

    it("never writes the entity of the form into the calendar", () => {
        const next = calendarFromFormValues(changed({ entity: "Entity.6b083b9e96ea7d8ab124d3c2", hideWeekends: false }), loadedCalendar(), ENTITY);

        expect(next).toEqual({ ...loadedCalendar(), hideWeekends: false });
        expect(next).not.toHaveProperty("entity");
    });
});
