import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePlannerToday } from "./usePlannerToday";

/**
 * @file Tests "today" of a planner. It is the day in the zone the planner gets (the tenant zone),
 * never the zone of the browser or the process. It moves at midnight of that zone without a reload,
 * and a new zone gives its own today at once. Without a zone there is no today.
 */

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
});
afterEach(() => {
    vi.useRealTimers();
});

describe("usePlannerToday", () => {
    it("gives the day of the zone, not of UTC", () => {
        // 23:30 UTC is already the next day in Berlin
        vi.setSystemTime(new Date("2026-11-24T23:30:00.000Z"));
        const { result } = renderHook(() => usePlannerToday("Europe/Berlin"));
        expect(result.current).toBe("2026-11-25");
    });

    it("moves to the next day at midnight of the zone", () => {
        vi.setSystemTime(new Date("2026-11-24T22:59:00.000Z"));
        const { result } = renderHook(() => usePlannerToday("Europe/Berlin"));
        expect(result.current).toBe("2026-11-24");
        act(() => { vi.advanceTimersByTime(59 * 1000); });
        expect(result.current).toBe("2026-11-24");
        act(() => { vi.advanceTimersByTime(60 * 1000); });
        expect(result.current).toBe("2026-11-25");
        // and again a day later
        act(() => { vi.advanceTimersByTime(24 * 60 * 60 * 1000); });
        expect(result.current).toBe("2026-11-26");
    });

    it("waits again when its timer fires a moment before midnight", () => {
        vi.setSystemTime(new Date("2026-11-24T22:59:00.000Z"));
        const { result } = renderHook(() => usePlannerToday("Europe/Berlin"));
        // the clock goes back 30 seconds, so the timer fires before midnight
        vi.setSystemTime(new Date("2026-11-24T22:58:30.000Z"));
        act(() => { vi.advanceTimersByTime(60 * 1000); });
        expect(result.current).toBe("2026-11-24");
        act(() => { vi.advanceTimersByTime(31 * 1000); });
        expect(result.current).toBe("2026-11-25");
    });

    it("takes the today of a new zone at once", () => {
        vi.setSystemTime(new Date("2026-11-24T23:30:00.000Z"));
        const { result, rerender } = renderHook(({ zone }) => usePlannerToday(zone), { initialProps: { zone: "UTC" as string | undefined } });
        expect(result.current).toBe("2026-11-24");
        rerender({ zone: "Europe/Berlin" });
        expect(result.current).toBe("2026-11-25");
        rerender({ zone: undefined });
        expect(result.current).toBeUndefined();
    });

    it("stops its timer on unmount", () => {
        vi.setSystemTime(new Date("2026-11-24T22:59:00.000Z"));
        const { unmount } = renderHook(() => usePlannerToday("Europe/Berlin"));
        expect(vi.getTimerCount()).toBe(1);
        unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
});
