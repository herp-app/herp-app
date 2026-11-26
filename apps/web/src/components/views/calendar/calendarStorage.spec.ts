import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { clearUserScopedStorage } from "../../../utils/session/userScopedStorage";
import { CALENDAR_STORAGE_KEY, readCalendarState, useCalendarStorage, writeCalendarState } from "./calendarStorage";

/**
 * @file Tests what a calendar view remembers in localStorage: its mode and the day it shows.
 * Values that are no mode or no day are left out, a broken store gives an empty state, every view
 * has its own state, and a user switch clears it.
 */

afterEach(() => localStorage.clear());

describe("calendar storage", () => {
    it("writes and reads the mode and the day of a view", () => {
        writeCalendarState("View.1", { mode: "day", anchor: "2026-11-25" });
        expect(readCalendarState("View.1")).toEqual({ mode: "day", anchor: "2026-11-25" });
        expect(readCalendarState("View.2")).toEqual({});
    });

    it("leaves out a mode that is unknown and a day that does not exist", () => {
        localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify({ "View.1": { mode: "year", anchor: "2026-02-30" } }));
        expect(readCalendarState("View.1")).toEqual({});
    });

    it("gives an empty state for a broken store", () => {
        localStorage.setItem(CALENDAR_STORAGE_KEY, "{broken");
        expect(readCalendarState("View.1")).toEqual({});
    });

    it("removes the day again with undefined, so the calendar follows today", () => {
        writeCalendarState("View.1", { mode: "week", anchor: "2026-11-25" });
        writeCalendarState("View.1", { anchor: undefined });
        expect(readCalendarState("View.1")).toEqual({ mode: "week" });
    });

    it("is cleared on a user switch", () => {
        writeCalendarState("View.1", { mode: "day" });
        clearUserScopedStorage();
        expect(localStorage.getItem(CALENDAR_STORAGE_KEY)).toBeNull();
    });

    it("keeps the state in the hook and writes it through", () => {
        const { result } = renderHook(() => useCalendarStorage("View.1"));
        act(() => result.current.setMode("workWeek"));
        act(() => result.current.setAnchor("2026-12-01"));
        expect(result.current.mode).toBe("workWeek");
        expect(result.current.anchor).toBe("2026-12-01");
        expect(readCalendarState("View.1")).toEqual({ mode: "workWeek", anchor: "2026-12-01" });
    });
});
