import type { MutableRefObject, PointerEvent as ReactPointerEvent, ReactElement, RefObject, TouchEvent as ReactTouchEvent } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useDraggable } from "@dnd-kit/core";
import { isFromControl } from "../entryClick";

/**
 * @file The drag of a calendar entry, to move it or (from its edge) to resize it. As in the planner
 * (PlannerDragHandle) only this small part holds the drag hook of dnd-kit, not the entry: a calendar
 * shows hundreds of entries, and the hook renders again on every change of the drag context. The
 * part hands the entry element to dnd-kit as the dragged node and hands its start of a drag to the
 * entry through a ref (useCalendarDragStart). A press on a control inside the entry (the ⋮ menu, a
 * link) does not start a drag, and a click without a move of 5 px stays a click (the sensors of
 * CalendarDndContext). A finger drags after a long press (decision 14) through dnd-kit's touch
 * sensor, so the part hands on the touch start too.
 */

/** What a drag of the calendar moves. */
export interface ICalendarDragData {
    type: "move" | "resize";
    /** The occurrence id of the entry. */
    id: string;
    hid: string;
}

/** The two ways dnd-kit starts a drag: a pointer down (mouse, pen) and a touch start (a finger). */
export interface CalendarDragStart {
    pointer?: (event: ReactPointerEvent<HTMLElement>) => void;
    touch?: (event: ReactTouchEvent<HTMLElement>) => void;
}

export interface ICalendarDragStart {
    startRef: MutableRefObject<CalendarDragStart | undefined>;
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
}

/** A press on the resize edge belongs to the resize, not to the move of the entry around it. */
const onResizeEdge = (target: EventTarget, currentTarget: HTMLElement): boolean =>
    target instanceof Element && !!target.closest("[data-calendar-resize]") && currentTarget.hasAttribute("data-calendar-entry");

/** The start of a drag for the element that is dragged. It is cheap, it reads no context. */
export function useCalendarDragStart(): ICalendarDragStart {
    const startRef = useRef<CalendarDragStart>();
    const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const start = startRef.current?.pointer;
        if (!start || isFromControl(event.currentTarget, event.target) || onResizeEdge(event.target, event.currentTarget)) return;
        start(event);
    }, []);
    const onTouchStart = useCallback((event: ReactTouchEvent<HTMLElement>) => {
        const start = startRef.current?.touch;
        if (!start || isFromControl(event.currentTarget, event.target) || onResizeEdge(event.target, event.currentTarget)) return;
        start(event);
    }, []);
    return useMemo(() => ({ startRef, onPointerDown, onTouchStart }), [onPointerDown, onTouchStart]);
}

type Props = {
    /** Unique among all draggables of the calendar. */
    dragId: string;
    data: ICalendarDragData;
    /** The element that is dragged. */
    nodeRef: RefObject<HTMLElement>;
    startRef: MutableRefObject<CalendarDragStart | undefined>;
};

export default function CalendarDragSource({ dragId, data, nodeRef, startRef }: Props): ReactElement | null {
    const { listeners, setNodeRef, setActivatorNodeRef } = useDraggable({ id: dragId, data });
    // Not a layout effect: this part is inside the entry, and on the first mount the layout effects
    // of a child run before the entry gets its ref (see PlannerDragHandle).
    useEffect(() => {
        setNodeRef(nodeRef.current);
        setActivatorNodeRef(nodeRef.current);
        return () => {
            setNodeRef(null);
            setActivatorNodeRef(null);
        };
    }, [nodeRef, setNodeRef, setActivatorNodeRef]);
    useEffect(() => {
        startRef.current = {
            pointer: listeners?.onPointerDown as CalendarDragStart["pointer"],
            touch: listeners?.onTouchStart as CalendarDragStart["touch"],
        };
        return () => {
            startRef.current = undefined;
        };
    }, [listeners, startRef]);
    return null;
}
