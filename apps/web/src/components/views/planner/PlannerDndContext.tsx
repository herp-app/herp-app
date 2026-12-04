import type { ReactElement, ReactNode, RefObject } from "react";
import type { Day } from "herp-times";
import type { CollisionDetection, DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core";
import type { IEntryRect, PlannerDragData, PlannerDropData, PlannerDropList } from "./insertionIndex";
import type { PlannerDropPlace } from "./plannerDrop";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useSensor, useSensors } from "@dnd-kit/core";
import { dropPlaceOf, dropTargetOf } from "./insertionIndex";

/**
 * @file The drag and drop of the planner. A card is dragged by its body and a group by its header
 * (on touch only by the grip, PlannerDragHandle), with the pointer only (no keyboard sensor). The
 * drop targets are the days, the groups inside a day and the backlog. The pointer picks the target
 * (pointerWithin), the group of the dragged card wins over the day. The dragged entry stays where
 * it is and a DragOverlay shows its display under the pointer. Nothing here changes the DOM. It
 * only reads the rects of the entries of the target list, so the middle-Y rule (insertionIndex.ts)
 * finds the index. The pointer height for that rule comes from the collision check, as
 * pointerWithin uses it. The delta of the drag events also holds how far the days scrolled during
 * the drag, and the rects of the entries already moved with that scroll. The list and its entries
 * carry data attributes: `data-planner-list` on a list, and `data-planner-entry` with
 * `data-entry-hids` on each entry. While a drag runs, the context gives the dragged hids and the
 * place under the pointer, so the dragged entry is dimmed and the target list shows an insertion
 * line. The place changes often during a drag, so it has its own context. A card reads only the
 * drag (usePlannerDragState), so a moving insertion line does not render the cards again.
 */

/** The state of a drag without the place under the pointer, for the cards. */
export interface IPlannerDragState {
    /** What is dragged while a drag runs. */
    drag?: PlannerDragData;
    /** The hids of the dragged cards while a drag runs. */
    dragged?: ReadonlySet<string>;
    /** False while a drop can not be written, e.g. the content path is not known yet. */
    enabled: boolean;
}

/** The state of a drag, for the lists. */
export interface IPlannerDndState extends IPlannerDragState {
    /** The place under the pointer while a drag runs. */
    place?: PlannerDropPlace;
}

const PlannerDragStateContext = createContext<IPlannerDragState>({ enabled: false });
const PlannerPlaceContext = createContext<PlannerDropPlace | undefined>(undefined);

/** The drag state of the planner around a card. It does not change while the pointer moves. */
export function usePlannerDragState(): IPlannerDragState {
    return useContext(PlannerDragStateContext);
}

/** The drag state of the planner around a day, a group or the backlog, with the place under the pointer. */
export function usePlannerDndState(): IPlannerDndState {
    const state = useContext(PlannerDragStateContext);
    const place = useContext(PlannerPlaceContext);
    return useMemo(() => ({ ...state, place }), [state, place]);
}

/** True for the data of a planner drop target. */
function isDropData(data: unknown): data is PlannerDropData {
    const type = (data as { type?: unknown } | undefined)?.type;
    return type === "day" || type === "group" || type === "backlog";
}

function isDragData(data: unknown): data is PlannerDragData {
    const value = data as { type?: unknown; hids?: unknown } | undefined;
    return (value?.type === "card" || value?.type === "group") && Array.isArray(value.hids);
}

/** The targets under the pointer, only the planner targets, the group of the dragged card first. */
export const plannerCollision: CollisionDetection = (args) => {
    const droppableContainers = args.droppableContainers.filter((container) => isDropData(container.data.current));
    const hits = pointerWithin({ ...args, droppableContainers });
    const drag = args.active.data.current;
    if (!isDragData(drag)) return [];
    const dataOf = (id: unknown): PlannerDropData | undefined => {
        const data = droppableContainers.find((container) => container.id === id)?.data.current;
        return isDropData(data) ? data : undefined;
    };
    const target = dropTargetOf(hits.map((hit) => dataOf(hit.id)).filter(isDropData), drag);
    return target ? hits.filter((hit) => dataOf(hit.id) === target) : [];
};

/** The list element of a drop target inside the planner. */
function listOf(root: HTMLElement, target: PlannerDropData, list: PlannerDropList): Element | undefined {
    if (target.type === "backlog") return root.querySelector("[data-planner-backlog] [data-planner-list]") ?? undefined;
    const day = Array.from(root.querySelectorAll("[data-planner-day]")).find((element) => element.getAttribute("data-planner-day") === target.day);
    if (!day) return undefined;
    const container = list === "group" && target.type === "group"
        ? Array.from(day.querySelectorAll("[data-planner-group]")).find((element) => element.getAttribute("data-planner-group") === target.groupKey)
        : day;
    return container?.querySelector("[data-planner-list]") ?? undefined;
}

/**
 * The rects of the entries of a list in shown order, without the dragged cards. A nested entry (a
 * card inside a group) belongs to the list of the group, not to the day.
 */
export function entryRectsOf(root: HTMLElement | null, target: PlannerDropData, list: PlannerDropList, dragged: ReadonlySet<string>): Array<IEntryRect> {
    const listElement = root ? listOf(root, target, list) : undefined;
    if (!listElement) return [];
    return Array.from(listElement.querySelectorAll("[data-planner-entry]"))
        .filter((entry) => entry.parentElement?.closest("[data-planner-list]") === listElement)
        .filter((entry) => !(entry.getAttribute("data-entry-hids") ?? "").split(" ").every((hid) => dragged.has(hid)))
        .map((entry) => {
            const rect = entry.getBoundingClientRect();
            return { top: rect.top, bottom: rect.bottom };
        });
}

/** An entry of a list as it renders: its node and the hids of its cards. */
export interface IListEntry {
    key: string;
    hids: ReadonlyArray<string>;
    node: ReactNode;
}

/**
 * The entries of a list with the insertion line at `index`. The index counts the entries without the
 * dragged cards, as a drop does. Undefined shows no line.
 */
export function withInsertLine(entries: ReadonlyArray<IListEntry>, index: number | undefined, dragged: ReadonlySet<string> | undefined, line: ReactNode): ReactNode[] {
    const nodes: ReactNode[] = [];
    let counted = 0;
    for (const entry of entries) {
        const isDragged = !!dragged && entry.hids.length > 0 && entry.hids.every((hid) => dragged.has(hid));
        if (!isDragged && counted === index) nodes.push(line);
        if (!isDragged) counted++;
        nodes.push(entry.node);
    }
    if (index !== undefined && index >= counted) nodes.push(line);
    return nodes;
}

/** The index of the insertion line in a list, or undefined when the place under the pointer is not in it. */
export function lineIndexOf(state: IPlannerDndState, list: { kind: "day"; day: Day } | { kind: "group"; day: Day; groupKey: string } | { kind: "backlog" }): number | undefined {
    const place = state.place;
    if (!place || place.kind !== list.kind) return undefined;
    if (place.kind === "backlog") return place.index;
    if (list.kind === "backlog" || place.day !== list.day) return undefined;
    if (list.kind === "group" && state.drag?.groupKey !== list.groupKey) return undefined;
    return place.index;
}

/**
 * The pointer height of a drag event. It is the pointer the collision check saw last. Without one it
 * is where the drag started plus how far it moved (this delta also holds the scroll since then).
 */
function pointerYOf(event: { activatorEvent: Event | null; delta: { y: number } }, pointerY: number | undefined): number {
    if (pointerY !== undefined) return pointerY;
    const start = (event.activatorEvent as { clientY?: unknown } | null)?.clientY;
    return typeof start === "number" ? start + event.delta.y : Number.NaN;
}

type Props = {
    /** The planner element. The lists are looked up inside it. */
    rootRef: RefObject<HTMLElement>;
    enabled: boolean;
    onDrop: (drag: PlannerDragData, place: PlannerDropPlace) => void;
    /** What shows under the pointer while a drag runs. */
    renderOverlay: (drag: PlannerDragData) => ReactNode;
    children: ReactNode;
};

const samePlace = (a: PlannerDropPlace | undefined, b: PlannerDropPlace | undefined): boolean =>
    a === b || (!!a && !!b && a.kind === b.kind && a.index === b.index && (a.kind === "backlog" || a.day === (b as { day?: string }).day));

export default function PlannerDndContext({ rootRef, enabled, onDrop, renderOverlay, children }: Props): ReactElement {
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
    const [drag, setDrag] = useState<PlannerDragData>();
    const [place, setPlace] = useState<PlannerDropPlace>();
    const dragged = useMemo(() => (drag ? new Set(drag.hids) : undefined), [drag]);
    // The pointer in the viewport, as the collision check of the running drag saw it.
    const pointerY = useRef<number>();
    const collision = useCallback<CollisionDetection>((args) => {
        pointerY.current = args.pointerCoordinates?.y;
        return plannerCollision(args);
    }, []);

    const placeOf = useCallback((event: DragMoveEvent | DragEndEvent): { data: PlannerDragData; place: PlannerDropPlace } | undefined => {
        const data = event.active.data.current;
        const target = event.over?.data.current;
        if (!isDragData(data) || !isDropData(target)) return undefined;
        const rectsOf = (drop: PlannerDropData, list: PlannerDropList) => entryRectsOf(rootRef.current, drop, list, new Set(data.hids));
        return { data, place: dropPlaceOf(data, target, pointerYOf(event, pointerY.current), rectsOf) };
    }, [rootRef]);

    const onDragStart = useCallback((event: DragStartEvent) => {
        const data = event.active.data.current;
        setDrag(isDragData(data) ? data : undefined);
        setPlace(undefined);
        pointerY.current = undefined;
    }, []);
    const onDragMove = useCallback((event: DragMoveEvent) => {
        const next = placeOf(event)?.place;
        setPlace((current) => (samePlace(current, next) ? current : next));
    }, [placeOf]);
    const onDragEnd = useCallback((event: DragEndEvent) => {
        setDrag(undefined);
        setPlace(undefined);
        const result = enabled ? placeOf(event) : undefined;
        if (result) onDrop(result.data, result.place);
    }, [enabled, onDrop, placeOf]);
    const onDragCancel = useCallback(() => {
        setDrag(undefined);
        setPlace(undefined);
    }, []);

    const state = useMemo<IPlannerDragState>(() => ({ drag, dragged, enabled }), [drag, dragged, enabled]);

    return <PlannerDragStateContext.Provider value={state}>
        <PlannerPlaceContext.Provider value={place}>
            <DndContext
                sensors={sensors}
                collisionDetection={collision}
                onDragStart={onDragStart}
                onDragMove={onDragMove}
                onDragEnd={onDragEnd}
                onDragCancel={onDragCancel}
            >
                {children}
                <DragOverlay dropAnimation={null}>
                    {drag ? renderOverlay(drag) : null}
                </DragOverlay>
            </DndContext>
        </PlannerPlaceContext.Provider>
    </PlannerDragStateContext.Provider>;
}
