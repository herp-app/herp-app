import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { clearUserScopedStorage } from "../../../utils/session/userScopedStorage";
import { PLANNER_STORAGE_KEY, readPlannerState, usePlannerStorage, writePlannerState } from "./plannerStorage";

/**
 * @file Tests what a planner remembers per view in localStorage: the start of its window and the
 * collapsed groups. Everything sits under one key that a user switch clears. A broken or blocked
 * localStorage never breaks the planner, it only forgets. A stored value that is no day or no list
 * of texts is ignored.
 */

const VIEW = "View.6179165c20b32aa362bfbd01";
const OTHER_VIEW = "View.6179165c20b32aa362bfbd02";

const stored = (): unknown => JSON.parse(localStorage.getItem(PLANNER_STORAGE_KEY) ?? "null");

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

describe("plannerStorage", () => {
    it("keeps the window start and the collapsed groups per view under one key", () => {
        writePlannerState(VIEW, { start: "2026-11-23" });
        writePlannerState(VIEW, { collapsed: ["epson-4p"] });
        writePlannerState(OTHER_VIEW, { start: "2027-01-04" });
        expect(stored()).toEqual({
            [VIEW]: { start: "2026-11-23", collapsed: ["epson-4p"] },
            [OTHER_VIEW]: { start: "2027-01-04" },
        });
        expect(readPlannerState(VIEW)).toEqual({ start: "2026-11-23", collapsed: ["epson-4p"] });
    });

    it("forgets the start when it is written as undefined", () => {
        writePlannerState(VIEW, { start: "2026-11-23", collapsed: ["a"] });
        writePlannerState(VIEW, { start: undefined });
        expect(readPlannerState(VIEW)).toEqual({ collapsed: ["a"] });
    });

    it("ignores a stored start that is no day and collapsed groups that are no texts", () => {
        localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify({ [VIEW]: { start: "2026-02-30", collapsed: ["a", 3, null] } }));
        expect(readPlannerState(VIEW)).toEqual({ collapsed: ["a"] });
        localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify({ [VIEW]: { start: "monday", collapsed: "a" } }));
        expect(readPlannerState(VIEW)).toEqual({});
        localStorage.setItem(PLANNER_STORAGE_KEY, "not json");
        expect(readPlannerState(VIEW)).toEqual({});
        localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify([1, 2]));
        expect(readPlannerState(VIEW)).toEqual({});
    });

    it("writes over a broken stored value", () => {
        localStorage.setItem(PLANNER_STORAGE_KEY, "not json");
        writePlannerState(VIEW, { start: "2026-11-23" });
        expect(stored()).toEqual({ [VIEW]: { start: "2026-11-23" } });
        localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify([1, 2]));
        writePlannerState(VIEW, { start: "2026-11-30" });
        expect(stored()).toEqual({ [VIEW]: { start: "2026-11-30" } });
    });

    it("survives a localStorage that throws on read and on write", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
        expect(readPlannerState(VIEW)).toEqual({});
        expect(() => writePlannerState(VIEW, { start: "2026-11-23" })).not.toThrow();

        const { result } = renderHook(() => usePlannerStorage(VIEW));
        expect(result.current.start).toBeUndefined();
        act(() => result.current.setStart("2026-12-07"));
        act(() => result.current.toggleGroup("epson-4p"));
        // the planner still works in memory
        expect(result.current.start).toBe("2026-12-07");
        expect(result.current.collapsed.has("epson-4p")).toBe(true);
    });

    it("is cleared on a user switch", () => {
        writePlannerState(VIEW, { start: "2026-11-23" });
        clearUserScopedStorage();
        expect(localStorage.getItem(PLANNER_STORAGE_KEY)).toBeNull();
    });
});

describe("usePlannerStorage", () => {
    it("starts with what is stored and writes every change through", () => {
        writePlannerState(VIEW, { start: "2026-11-23", collapsed: ["a"] });
        const { result } = renderHook(() => usePlannerStorage(VIEW));
        expect(result.current.start).toBe("2026-11-23");
        expect([...result.current.collapsed]).toEqual(["a"]);

        act(() => result.current.setStart("2026-11-30"));
        act(() => result.current.toggleGroup("b"));
        act(() => result.current.toggleGroup("a"));
        expect(result.current.start).toBe("2026-11-30");
        expect([...result.current.collapsed]).toEqual(["b"]);
        expect(readPlannerState(VIEW)).toEqual({ start: "2026-11-30", collapsed: ["b"] });

        act(() => result.current.setStart(undefined));
        expect(result.current.start).toBeUndefined();
        expect(readPlannerState(VIEW)).toEqual({ collapsed: ["b"] });
    });

    it("reads the state of another view when the view changes", () => {
        writePlannerState(VIEW, { start: "2026-11-23" });
        writePlannerState(OTHER_VIEW, { start: "2027-01-04", collapsed: ["x"] });
        const { result, rerender } = renderHook(({ view }) => usePlannerStorage(view), { initialProps: { view: VIEW } });
        expect(result.current.start).toBe("2026-11-23");
        rerender({ view: OTHER_VIEW });
        expect(result.current.start).toBe("2027-01-04");
        expect([...result.current.collapsed]).toEqual(["x"]);
    });

    it("keeps its callbacks while the view stays", () => {
        const { result, rerender } = renderHook(() => usePlannerStorage(VIEW));
        const { setStart, toggleGroup } = result.current;
        rerender();
        expect(result.current.setStart).toBe(setStart);
        expect(result.current.toggleGroup).toBe(toggleGroup);
    });
});
