import type { CalendarMode } from "herp-types";
import type { Day } from "herp-times";
import { CALENDAR_MODES } from "herp-types";
import { addDays } from "herp-times";
import { useCallback, useMemo, useState } from "react";

/**
 * @file What a calendar view remembers per view in localStorage: the mode the person chose and the
 * day it shows. Without a day the calendar follows today. A value that is no mode or no existing
 * day is left out, a store that can not be read gives an empty state, and writing never throws.
 */

/** The localStorage key of all calendar views. */
export const CALENDAR_STORAGE_KEY = "calendar";

/** What one calendar view remembers. */
export interface ICalendarViewState {
    mode?: CalendarMode;
    /** A day the calendar shows. Without it the calendar shows today. */
    anchor?: Day;
}

type StoredCalendars = Record<string, ICalendarViewState>;

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: unknown): value is Day {
    if (typeof value !== "string" || !DAY_TEXT.test(value)) return false;
    try {
        // addDays throws on a day that does not exist
        return addDays(value, 0) === value;
    } catch {
        return false;
    }
}

function isMode(value: unknown): value is CalendarMode {
    return typeof value === "string" && (CALENDAR_MODES as ReadonlyArray<string>).includes(value);
}

function readAll(): StoredCalendars {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(CALENDAR_STORAGE_KEY) ?? "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as StoredCalendars : {};
    } catch {
        return {};
    }
}

/** The stored state of a view. Values that are no mode or no day are left out. */
export function readCalendarState(viewHid: string): ICalendarViewState {
    const raw: unknown = readAll()[viewHid];
    if (!raw || typeof raw !== "object") return {};
    const { mode, anchor } = raw as Record<string, unknown>;
    const state: ICalendarViewState = {};
    if (isMode(mode)) state.mode = mode;
    if (isDay(anchor)) state.anchor = anchor;
    return state;
}

/** Writes a part of the state of a view. A key with undefined is removed. It never throws. */
export function writeCalendarState(viewHid: string, patch: Partial<ICalendarViewState>): void {
    try {
        const all = readAll();
        const next: ICalendarViewState = { ...readCalendarState(viewHid), ...patch };
        if (next.mode === undefined) delete next.mode;
        if (next.anchor === undefined) delete next.anchor;
        all[viewHid] = next;
        localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(all));
    } catch {
        // blocked or full, the calendar keeps the state in memory
    }
}

export interface ICalendarStorage {
    mode?: CalendarMode;
    setMode: (mode: CalendarMode) => void;
    anchor?: Day;
    /** Sets the shown day, undefined goes back to today. */
    setAnchor: (day: Day | undefined) => void;
}

interface IViewMemory {
    viewHid: string;
    state: ICalendarViewState;
}

/** The remembered state of a calendar view, in React state and written through to localStorage. */
export function useCalendarStorage(viewHid: string): ICalendarStorage {
    const [memory, setMemory] = useState<IViewMemory>(() => ({ viewHid, state: readCalendarState(viewHid) }));
    // another view reads its own state, in the same render
    const current = memory.viewHid === viewHid ? memory : { viewHid, state: readCalendarState(viewHid) };
    if (current !== memory) setMemory(current);

    const update = useCallback((patch: Partial<ICalendarViewState>) => {
        setMemory((previous) => {
            const base = previous.viewHid === viewHid ? previous.state : readCalendarState(viewHid);
            writeCalendarState(viewHid, patch);
            return { viewHid, state: { ...base, ...patch } };
        });
    }, [viewHid]);

    const setMode = useCallback((mode: CalendarMode) => update({ mode }), [update]);
    const setAnchor = useCallback((anchor: Day | undefined) => update({ anchor }), [update]);
    const { mode, anchor } = current.state;
    return useMemo(() => ({ mode, setMode, anchor, setAnchor }), [mode, setMode, anchor, setAnchor]);
}
