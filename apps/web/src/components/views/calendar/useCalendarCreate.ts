import type { RefObject } from "react";
import type { CalendarTarget } from "./calendarDrop";
import { useEffect, useRef } from "react";
import { targetAt } from "./calendarPointer";
import { geometryOf } from "./CalendarDndContext";

/**
 * @file The create gesture of the calendar (plan 5.6, decisions 9, 14, 15): a press on an empty part
 * of a day column, of the all-day band or of a month cell starts a new entry there. With a mouse the
 * person can pull it open over more time (or more days in the month) and a draft shows the range
 * while pulling. A click without a move starts an entry of the default length. A finger only taps
 * (a tap starts the default length), a drag of a finger scrolls. A press on an entry, a button or a
 * link is not a create. While the record rail shows a record, the first click only closes the rail
 * (also in a calendar that can not create). A click starts in the slot under the pointer (rounded
 * down), the end of a pull may be midnight. Esc or a cancelled pointer ends a pull without a create.
 */

/** A pointer that moves less than this (px) is a click, not a pull. */
const CLICK_DISTANCE = 5;

const DAY_MINUTES = 24 * 60;

const NOT_EMPTY = "[data-calendar-entry], button, a, input, textarea, select, [role=button], [data-calendar-resize]";
const CREATE_AREA = "[data-calendar-day], [data-calendar-band], [data-calendar-month-day]";

export interface ICalendarCreateInput {
    /** The calendar element. Presses are heard inside it. */
    rootRef: RefObject<HTMLElement>;
    /** False: no create (read only, no create action, no zone yet, a view without actions). */
    enabled: boolean;
    snapMinutes: number;
    /** True while the record rail shows a record. Then a press only closes it (decision 15). */
    railOpen: boolean;
    closeRail: () => void;
    /** The range while the mouse pulls it open. */
    onPull: (start: CalendarTarget, end: CalendarTarget) => void;
    /** The range when the press ends; no end for a click or a tap. */
    onCreate: (start: CalendarTarget, end: CalendarTarget | undefined) => void;
    /** A pull that ends without a create (Esc, a cancelled pointer): its draft goes away. */
    onCancel: () => void;
}

export function useCalendarCreate(input: ICalendarCreateInput): void {
    // the latest input in a ref, so the listener stays the same while the calendar renders
    const latest = useRef(input);
    latest.current = input;
    const { rootRef } = input;

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return undefined;
        const onPointerDown = (event: PointerEvent) => {
            const current = latest.current;
            if (event.button !== 0 || !event.isPrimary) return;
            const element = event.target instanceof Element ? event.target : undefined;
            if (!element || element.closest(NOT_EMPTY) || !element.closest(CREATE_AREA)) return;
            // a rail that shows a record closes on a click into an empty place (decision 15), also
            // when the calendar can not create; a swipe that scrolls does not close it
            const closesRail = current.railOpen;
            if (!closesRail && !current.enabled) return;
            const start = closesRail ? undefined : targetAt(event.clientX, event.clientY, geometryOf(root), current.snapMinutes, 0, { round: "floor" });
            if (!closesRail && !start) return;
            const mouse = event.pointerType === "mouse";
            // no text selection while the mouse pulls
            if (mouse && start) event.preventDefault();
            const from = { x: event.clientX, y: event.clientY };
            let pulled: CalendarTarget | undefined;
            const onMove = (move: PointerEvent) => {
                if (!mouse || !start) return;
                if (Math.hypot(move.clientX - from.x, move.clientY - from.y) < CLICK_DISTANCE && !pulled) return;
                const end = targetAt(move.clientX, move.clientY, geometryOf(root), latest.current.snapMinutes, 0, { maxMinute: DAY_MINUTES });
                // a pull stays in the kind of its start: slots with slots, days with days
                if (!end || end.kind !== start.kind) return;
                if (JSON.stringify(end) === JSON.stringify(pulled)) return;
                pulled = end;
                latest.current.onPull(start, end);
            };
            const stop = () => {
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", finish);
                window.removeEventListener("pointercancel", cancel);
                window.removeEventListener("keydown", onKey, true);
            };
            const finish = (up: PointerEvent) => {
                stop();
                // a finger that moved scrolled the page, it neither closes nor creates
                const moved = Math.hypot(up.clientX - from.x, up.clientY - from.y) >= CLICK_DISTANCE * 2;
                if (!mouse && moved) {
                    if (pulled) latest.current.onCancel();
                    return;
                }
                if (closesRail) {
                    if (!moved) latest.current.closeRail();
                    return;
                }
                if (start) latest.current.onCreate(start, pulled);
            };
            const cancel = () => {
                stop();
                if (pulled) latest.current.onCancel();
            };
            const onKey = (key: KeyboardEvent) => {
                if (key.key !== "Escape") return;
                cancel();
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", finish);
            window.addEventListener("pointercancel", cancel);
            window.addEventListener("keydown", onKey, true);
        };
        root.addEventListener("pointerdown", onPointerDown);
        return () => root.removeEventListener("pointerdown", onPointerDown);
    }, [rootRef]);
}
