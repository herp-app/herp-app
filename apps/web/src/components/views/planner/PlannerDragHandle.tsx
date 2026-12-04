import type { MutableRefObject, PointerEvent as ReactPointerEvent, ReactElement, RefObject } from "react";
import type { PlannerDragData } from "./insertionIndex";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useDraggable } from "@dnd-kit/core";
import { Icon } from "herp-ui";
import { isFromControl } from "../entryClick";

/**
 * @file The drag of a planner card or group. The whole card (or the group header) starts the drag,
 * as in the kanban. A press on a control inside it (the ⋮ menu, the checkbox, a link, the collapse
 * button) does not. A click without a move of 5 px stays a click (PointerSensor of
 * PlannerDndContext).
 *
 * The drag hook of dnd-kit renders again on every change of the dnd context, for example when a day
 * registers as a drop target. A planner can show hundreds of cards, so only this small grip holds
 * the hook, not the whole card. The grip hands the card (or group) element to dnd-kit as the dragged
 * node, so the drag overlay gets its size. It hands its start of a drag to the card through a ref
 * (usePlannerDragStart), so the card itself does not render again during a drag.
 *
 * On touch the card scrolls the page, so a touch drag starts only on the grip. The grip does not
 * scroll the page (CSS touch-action). The planner drags with the pointer only, so the grip is no
 * button and takes no focus.
 */

/** Starts a drag of dnd-kit from a pointer down. */
export type PlannerDragStart = (event: ReactPointerEvent<HTMLElement>) => void;

export interface IPlannerDragStart {
    /** Set by the grip while the card can be dragged. */
    startRef: MutableRefObject<PlannerDragStart | undefined>;
    /** For the card (or the group header): starts the drag, but not from a control inside it. */
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** True when the press is on the grip. */
const onGrip = (event: ReactPointerEvent<HTMLElement>): boolean =>
    event.target instanceof Element && !!event.target.closest("[data-drag-handle]");

/** The start of a drag for the element that is dragged. It is cheap, it reads no context. */
export function usePlannerDragStart(): IPlannerDragStart {
    const startRef = useRef<PlannerDragStart>();
    const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const start = startRef.current;
        if (!start || isFromControl(event.currentTarget, event.target)) return;
        // a touch or a pen on the body scrolls the page
        if (event.pointerType !== "mouse" && !onGrip(event)) return;
        start(event);
    }, []);
    return useMemo(() => ({ startRef, onPointerDown }), [onPointerDown]);
}

type Props = {
    /** Unique among all draggables of the planner. */
    id: string;
    data: PlannerDragData;
    /** The element that is dragged: the card or the group. */
    nodeRef: RefObject<HTMLElement>;
    /** Where the grip puts its start of a drag, from usePlannerDragStart. */
    startRef: MutableRefObject<PlannerDragStart | undefined>;
    className: string;
};

export default function PlannerDragHandle({ id, data, nodeRef, startRef, className }: Props): ReactElement {
    const { listeners, setNodeRef, setActivatorNodeRef } = useDraggable({ id, data });
    // Not a layout effect: the grip is inside the card, and on the first mount the layout effects of
    // a child run before the card gets its ref. The normal effect runs after all refs are set.
    useEffect(() => {
        setNodeRef(nodeRef.current);
        setActivatorNodeRef(nodeRef.current);
        return () => {
            setNodeRef(null);
            setActivatorNodeRef(null);
        };
    }, [nodeRef, setNodeRef, setActivatorNodeRef]);
    useEffect(() => {
        startRef.current = listeners?.onPointerDown as PlannerDragStart | undefined;
        return () => {
            startRef.current = undefined;
        };
    }, [listeners, startRef]);
    return <span className={className} data-drag-handle="">
        <Icon name="drag_indicator" size="md" />
    </span>;
}
