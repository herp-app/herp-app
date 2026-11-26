import type { Day } from "herp-times";
import { addDays } from "herp-times";
import { useCallback, useMemo, useState } from "react";

/**
 * @file What a planner remembers per view in localStorage: the start of its window and the group
 * values the user collapsed. Everything sits under one key, which a user switch clears (see
 * userScopedStorage.ts). localStorage can be blocked or full, so every read and write is in a
 * try/catch. Then the planner keeps its state in memory and only forgets it on the next mount.
 */

/** The localStorage key of all planner views. */
export const PLANNER_STORAGE_KEY = "planner";

/** What one planner view remembers. */
export interface IPlannerViewState {
    /** A day in the first week of the window. Without it the window starts at today. */
    start?: Day;
    /** The group values whose groups are collapsed, on every day. */
    collapsed?: Array<string>;
}

type StoredPlanners = Record<string, IPlannerViewState>;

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

function readAll(): StoredPlanners {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(PLANNER_STORAGE_KEY) ?? "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as StoredPlanners : {};
    } catch {
        return {};
    }
}

/** The stored state of a view. Values that are not a day or not a list of texts are left out. */
export function readPlannerState(viewHid: string): IPlannerViewState {
    const raw: unknown = readAll()[viewHid];
    if (!raw || typeof raw !== "object") return {};
    const { start, collapsed } = raw as Record<string, unknown>;
    const state: IPlannerViewState = {};
    if (isDay(start)) state.start = start;
    if (Array.isArray(collapsed)) state.collapsed = collapsed.filter((key): key is string => typeof key === "string");
    return state;
}

/** Writes a part of the state of a view. A key with undefined is removed. It never throws. */
export function writePlannerState(viewHid: string, patch: Partial<IPlannerViewState>): void {
    try {
        const all = readAll();
        const next: IPlannerViewState = { ...readPlannerState(viewHid), ...patch };
        if (next.start === undefined) delete next.start;
        if (next.collapsed === undefined) delete next.collapsed;
        all[viewHid] = next;
        localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(all));
    } catch {
        // blocked or full, the planner keeps the state in memory
    }
}

export interface IPlannerStorage {
    start?: Day;
    /** Sets the window start, undefined goes back to today. */
    setStart: (day: Day | undefined) => void;
    collapsed: ReadonlySet<string>;
    /** Collapses or opens the groups with this value. */
    toggleGroup: (key: string) => void;
}

interface IViewMemory {
    viewHid: string;
    state: IPlannerViewState;
}

/** The remembered state of a planner view, in React state and written through to localStorage. */
export function usePlannerStorage(viewHid: string): IPlannerStorage {
    const [memory, setMemory] = useState<IViewMemory>(() => ({ viewHid, state: readPlannerState(viewHid) }));
    // another view reads its own state, in the same render
    const current = memory.viewHid === viewHid ? memory : { viewHid, state: readPlannerState(viewHid) };
    if (current !== memory) setMemory(current);

    const update = useCallback((change: (state: IPlannerViewState) => Partial<IPlannerViewState>) => {
        setMemory((previous) => {
            const base = previous.viewHid === viewHid ? previous.state : readPlannerState(viewHid);
            const patch = change(base);
            writePlannerState(viewHid, patch);
            return { viewHid, state: { ...base, ...patch } };
        });
    }, [viewHid]);

    const setStart = useCallback((day: Day | undefined) => update(() => ({ start: day })), [update]);
    const toggleGroup = useCallback((key: string) => update((state) => {
        const collapsed = state.collapsed ?? [];
        return { collapsed: collapsed.includes(key) ? collapsed.filter((item) => item !== key) : [...collapsed, key] };
    }), [update]);

    const { start, collapsed } = current.state;
    const collapsedSet = useMemo(() => new Set(collapsed ?? []), [collapsed]);
    return useMemo(
        () => ({ start, setStart, collapsed: collapsedSet, toggleGroup }),
        [start, setStart, collapsedSet, toggleGroup],
    );
}
