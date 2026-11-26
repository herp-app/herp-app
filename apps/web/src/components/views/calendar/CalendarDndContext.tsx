import type { ReactElement, ReactNode, RefObject } from "react";
import type { DragStartEvent, PointerSensorOptions, SensorProps } from "@dnd-kit/core";
import type { CalendarTarget } from "./calendarDrop";
import type { ICalendarGeometry } from "./calendarPointer";
import type { ICalendarDragData } from "./CalendarDragSource";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DndContext, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { targetAt } from "./calendarPointer";

/**
 * @file The drag and drop of the calendar on dnd-kit (decision 32): moving an entry and resizing it
 * from its edge. There are no drop zones: the target is read from the pointer and the rectangles of
 * the day columns, the all-day band, the visible part of the grid and the month cells
 * (calendarPointer). The pointer is read from the page while the drag runs, not from dnd-kit's
 * delta, which adds the scroll of the grid a second time when it scrolls during a drag. A mouse or a
 * pen drags after a move of 5 px (a click stays a click), a finger after a long press with dnd-kit's
 * touch sensor, which keeps the page from scrolling once the drag runs (decision 14). Esc cancels a
 * drag (dnd-kit). While a drag runs the calendar shows where the entry would land (onPreview), the
 * drop hands the target to onDrop. A move also hands the target where the entry was grabbed, so the
 * entry moves by the way of the pointer (shiftTarget). The data of the drag is kept from its start:
 * once the preview draws the entry in another column, the element that started the drag is gone.
 */

/** Mouse and pen: a drag after 5 px. A finger is left to the touch sensor. */
class CalendarPointerSensor extends PointerSensor {
    static activators: typeof PointerSensor.activators = [{
        eventName: "onPointerDown",
        handler: (event, options) => event.nativeEvent.pointerType !== "touch" && PointerSensor.activators[0].handler(event, options),
    }];

    constructor(props: SensorProps<PointerSensorOptions>) {
        super({ ...props, options: { ...props.options, activationConstraint: { distance: 5 } } });
    }
}

/** The running drag, for the entries. */
export interface ICalendarDragState {
    /** The id of the dragged occurrence while a drag runs. */
    draggedId?: string;
    /** False while no drag may start (read only, no content path yet, a view without actions). */
    enabled: boolean;
}

const CalendarDragStateContext = createContext<ICalendarDragState>({ enabled: false });

/** The drag state around an entry. */
export function useCalendarDragState(): ICalendarDragState {
    return useContext(CalendarDragStateContext);
}

const isDragData = (data: unknown): data is ICalendarDragData => {
    const value = data as { type?: unknown; id?: unknown } | undefined;
    return (value?.type === "move" || value?.type === "resize") && typeof value.id === "string";
};

/** Reads the rectangles of the drop areas of the calendar from the page. */
export function geometryOf(root: HTMLElement | null): ICalendarGeometry {
    const scroller = root?.querySelector<HTMLElement>("[data-calendar-scroller]")?.getBoundingClientRect();
    if (!root) return { columns: [] };
    const columns = Array.from(root.querySelectorAll<HTMLElement>("[data-calendar-day]")).map((column) => {
        const rect = column.getBoundingClientRect();
        return { day: column.dataset.calendarDay ?? "", left: rect.left, right: rect.right, top: rect.top, height: rect.height };
    });
    const band = root.querySelector<HTMLElement>("[data-calendar-band]")?.getBoundingClientRect();
    const monthCells = Array.from(root.querySelectorAll<HTMLElement>("[data-calendar-month-day]")).map((cell) => {
        const rect = cell.getBoundingClientRect();
        return { day: cell.dataset.calendarMonthDay ?? "", left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    const first = columns[0];
    return {
        columns,
        // a column is the full day, so its top is minute 0 and its height is 24 hours
        gridTop: first?.top,
        hourHeight: first ? first.height / 24 : undefined,
        band: band ? { top: band.top, bottom: band.bottom } : undefined,
        viewport: scroller ? { top: scroller.top, bottom: scroller.bottom } : undefined,
        monthCells: monthCells.length > 0 ? monthCells : undefined,
    };
}

type Props = {
    /** The calendar element. The drop areas are looked up inside it. */
    rootRef: RefObject<HTMLElement>;
    enabled: boolean;
    snapMinutes: number;
    /** The target under the pointer while a drag runs (undefined when it ends or leaves every area), and where a move grabbed the entry. */
    onPreview: (drag: ICalendarDragData, target: CalendarTarget | undefined, grab: CalendarTarget | undefined) => void;
    onDrop: (drag: ICalendarDragData, target: CalendarTarget, grab: CalendarTarget | undefined) => void;
    children: ReactNode;
};

/** The viewport point of a pointer or touch event. */
function pointOf(event: Event | null): { x: number; y: number } | undefined {
    if (!event) return undefined;
    const touch = (event as TouchEvent).touches?.[0] ?? (event as TouchEvent).changedTouches?.[0];
    const source = touch ?? (event as PointerEvent);
    return typeof source.clientX === "number" && typeof source.clientY === "number" ? { x: source.clientX, y: source.clientY } : undefined;
}

export default function CalendarDndContext({ rootRef, enabled, snapMinutes, onPreview, onDrop, children }: Props): ReactElement {
    const sensors = useSensors(
        useSensor(CalendarPointerSensor),
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    );
    const [draggedId, setDraggedId] = useState<string>();
    // The data of the running drag, kept from its start. The preview draws the entry in another
    // column as a new element with another drag id, then dnd-kit no longer has the data of the drag.
    const active = useRef<ICalendarDragData>();
    const pointer = useRef<{ x: number; y: number }>();
    const grab = useRef<CalendarTarget>();
    const lastTarget = useRef<CalendarTarget>();
    const stopTracking = useRef<() => void>();

    const targetOf = useCallback((drag: ICalendarDragData): CalendarTarget | undefined => {
        const at = pointer.current;
        if (!at) return undefined;
        // the end of a resize may be midnight, a start ends one step before it
        return targetAt(at.x, at.y, geometryOf(rootRef.current), snapMinutes, 0, drag.type === "resize" ? { maxMinute: 24 * 60 } : {});
    }, [rootRef, snapMinutes]);

    const finish = useCallback(() => {
        stopTracking.current?.();
        stopTracking.current = undefined;
        active.current = undefined;
        pointer.current = undefined;
        grab.current = undefined;
        lastTarget.current = undefined;
        setDraggedId(undefined);
    }, []);
    // a drag that is still running when the calendar goes away stops listening
    useEffect(() => () => stopTracking.current?.(), []);

    const onDragStart = useCallback((event: DragStartEvent) => {
        const data = event.active.data.current;
        if (!isDragData(data)) return;
        active.current = { ...data };
        pointer.current = pointOf(event.activatorEvent);
        const track = (move: Event) => {
            const at = pointOf(move);
            if (at) pointer.current = at;
        };
        window.addEventListener("pointermove", track, true);
        window.addEventListener("touchmove", track, true);
        stopTracking.current = () => {
            window.removeEventListener("pointermove", track, true);
            window.removeEventListener("touchmove", track, true);
        };
        grab.current = data.type === "move" ? targetOf(data) : undefined;
        lastTarget.current = undefined;
        setDraggedId(data.id);
    }, [targetOf]);

    const onDragMove = useCallback(() => {
        const data = active.current;
        if (!data) return;
        const target = targetOf(data);
        // only a new target renders again, not every pixel of the pointer
        if (JSON.stringify(lastTarget.current) === JSON.stringify(target)) return;
        lastTarget.current = target;
        onPreview(data, target, grab.current);
    }, [targetOf, onPreview]);

    const onDragEnd = useCallback(() => {
        const data = active.current;
        if (data) {
            const target = targetOf(data) ?? lastTarget.current;
            onPreview(data, undefined, undefined);
            if (target) onDrop(data, target, grab.current);
        }
        finish();
    }, [targetOf, onPreview, onDrop, finish]);

    const onDragCancel = useCallback(() => {
        const data = active.current;
        if (data) onPreview(data, undefined, undefined);
        finish();
    }, [onPreview, finish]);

    const state = useMemo(() => ({ draggedId, enabled }), [draggedId, enabled]);
    return <DndContext sensors={sensors} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
        <CalendarDragStateContext.Provider value={state}>{children}</CalendarDragStateContext.Provider>
    </DndContext>;
}
