import type { IEntity, IValues } from "herp-types";
import { CALENDAR_MODES, CALENDAR_SLOT_MINUTES, CALENDAR_SNAP_MINUTES, type CalendarMode } from "herp-types";
import isEqual from "lodash/isEqual";
import { asPlain, finiteNumberOf, hidOf, weekdayToForm, withoutEmpty, type Plain } from "./viewEditorValues";

/**
 * @file The mapping between viewType.calendar and the values of the calendar editor form
 * (calendarFormSchema.ts). The form holds hids, the configuration can hold loaded objects, as the
 * api sends them. A key the user did not change keeps its old value, also a loaded object, so a
 * round trip without a change gives no change. The item actions and the settings are not in the
 * form and stay as they are. The api update keeps a key that is left out, so an emptied key is
 * written as null, and an emptied reference as an empty text, like the planner does. The time and
 * the colour are blocks: the api builds a block from the one kind it gets, so a switched block is
 * written with its new kind only and the old kind is gone after the save. The grid and snap
 * minutes in the form are the allowed steps (decision 3a). Other minutes from a yml do not show and
 * stay until the person picks a value.
 */

/** The keys of the calendar that hold one reference. */
const REFERENCE_KEYS = ["display", "createAction", "editForm"] as const;

/** The keys of the calendar that hold one plain value, each with the value the form shows. */
const VALUE_KEYS: Record<string, (value: unknown) => string | number | undefined> = {
    title: (value) => (typeof value === "string" && value.trim() !== "" ? value : undefined),
    defaultMode: (value) => modeOf(value),
    firstDayOfWeek: weekdayToForm,
    slotMinutes: (value) => allowedMinutesOf(value, CALENDAR_SLOT_MINUTES),
    snapMinutes: (value) => allowedMinutesOf(value, CALENDAR_SNAP_MINUTES),
    dayStartHour: finiteNumberOf,
    dayEndHour: finiteNumberOf,
};

/** The keys whose form value is the text of a number in the configuration. */
const NUMBER_TEXT_KEYS = new Set(["firstDayOfWeek", "slotMinutes", "snapMinutes"]);

function modeOf(value: unknown): CalendarMode | undefined {
    return CALENDAR_MODES.find((mode) => mode === value);
}

/** The known modes in the given order, or undefined when the value is no list. */
function modesOf(value: unknown): CalendarMode[] | undefined {
    if (!Array.isArray(value)) return undefined;
    return value.map(modeOf).filter((mode): mode is CalendarMode => mode !== undefined);
}

/** The minutes as the enumeration of the form holds them, when they are one of the allowed steps. */
function allowedMinutesOf(value: unknown, allowed: ReadonlyArray<number>): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    const minutes = Number(value);
    return allowed.includes(minutes) ? String(minutes) : undefined;
}

/** A filter text, or undefined for an empty one. */
function filterOf(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The time with hids. A range wins when a yml holds both kinds, like in the calendar. */
function timeToForm(time: unknown): Plain | undefined {
    const block = asPlain(time);
    const range = asPlain(block?.range);
    if (range) return { range: withoutEmpty({ field: hidOf(range.field) }) };
    const fields = asPlain(block?.fields);
    if (!fields) return undefined;
    return {
        fields: withoutEmpty({
            start: hidOf(fields.start),
            end: hidOf(fields.end),
            defaultDuration: finiteNumberOf(fields.defaultDuration),
            allDay: hidOf(fields.allDay),
        }),
    };
}

/**
 * The time as the save sends it: only the picked kind, with every key of it and null for an empty
 * one. The other kind is left out, the api then drops it.
 */
function timeToSave(time: Plain): Plain {
    const range = asPlain(time.range);
    if (range) return { range: { field: range.field ?? null } };
    const fields = asPlain(time.fields) ?? {};
    return {
        fields: {
            start: fields.start ?? null,
            end: fields.end ?? null,
            defaultDuration: fields.defaultDuration ?? null,
            allDay: fields.allDay ?? null,
        },
    };
}

/** The colour with hids, or undefined when it has no kind with a value. */
function colorToForm(color: unknown): Plain | undefined {
    const block = asPlain(color);
    const field = hidOf(block?.field);
    if (field) return { field };
    return typeof block?.token === "string" && block.token.trim() !== "" ? { token: block.token } : undefined;
}

/** The values of the calendar editor form for a calendar of the given view entity. */
export function calendarToFormValues(calendar: Plain | undefined, entity: IEntity | undefined): IValues {
    const source = calendar ?? {};
    const values: Plain = { _hid: "" };
    const entityHid = hidOf(entity);
    if (entityHid) values.entity = entityHid;
    const time = timeToForm(source.time);
    if (time) values.time = time;
    for (const key of REFERENCE_KEYS) {
        const hid = hidOf(source[key]);
        if (hid) values[key] = hid;
    }
    for (const [key, valueOf] of Object.entries(VALUE_KEYS)) {
        const value = valueOf(source[key]);
        if (value !== undefined) values[key] = value;
    }
    const color = colorToForm(source.color);
    if (color) values.color = color;
    const filter = filterOf(asPlain(source.background)?.filter);
    if (filter) values.background = { filter };
    const modes = modesOf(source.modes);
    if (modes) values.modes = modes;
    values.editable = source.editable !== false;
    values.hideWeekends = source.hideWeekends === true;
    return values as IValues;
}

/**
 * The calendar with the changes of the form values, or undefined when nothing changed.
 * A key the form did not send (a field with an error) keeps its value. The entity of the form is
 * never written. A time block the form emptied keeps the stored time: the api needs a time, a save
 * without it would be refused.
 */
export function calendarFromFormValues(formValues: IValues, calendar: Plain, entity: IEntity | undefined): Plain | undefined {
    const form = formValues as unknown as Plain;
    const previous = calendarToFormValues(calendar, entity) as unknown as Plain;
    const next: Plain = { ...calendar };
    let changed = false;
    const write = (key: string, value: unknown) => {
        next[key] = value;
        changed = true;
    };

    for (const key of REFERENCE_KEYS) {
        if (form[key] === undefined) continue;
        const picked = hidOf(form[key]);
        if (picked !== previous[key]) write(key, picked ?? "");
    }

    for (const [key, valueOf] of Object.entries(VALUE_KEYS)) {
        if (form[key] === undefined) continue;
        const value = valueOf(form[key]);
        if (value === previous[key]) continue;
        if (value === undefined) write(key, null);
        else write(key, NUMBER_TEXT_KEYS.has(key) ? Number(value) : value);
    }

    const time = form.time === undefined || form.time === null ? undefined : timeToForm(form.time);
    if (time && !isEqual(time, previous.time)) write("time", timeToSave(time));

    if (form.color !== undefined) {
        const color = colorToForm(form.color);
        if (!isEqual(color, previous.color)) write("color", color ?? null);
    }

    if (form.background !== undefined) {
        const filter = filterOf(asPlain(form.background)?.filter);
        if (filter !== asPlain(previous.background)?.filter) {
            write("background", filter ? { ...(asPlain(calendar.background) ?? {}), filter } : null);
        }
    }

    if (form.modes !== undefined) {
        const modes = modesOf(form.modes) ?? [];
        if (!isEqual(modes, previous.modes ?? [])) write("modes", modes.length > 0 ? modes : null);
    }

    if (form.editable !== undefined) {
        const editable = form.editable !== false;
        if (editable !== previous.editable) write("editable", editable);
    }

    if (form.hideWeekends !== undefined) {
        const hideWeekends = form.hideWeekends === true;
        if (hideWeekends !== previous.hideWeekends) write("hideWeekends", hideWeekends);
    }

    return changed ? next : undefined;
}
