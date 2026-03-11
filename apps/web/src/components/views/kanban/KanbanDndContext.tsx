import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { IValues } from "herp-types";
import {
    DndContext,
    DragOverlay,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragMoveEvent,
    type DragStartEvent,
} from "@dnd-kit/core";

type KanbanDndState = {
    /** Which column the pointer is currently over (resolved through cards too) */
    activeOverColumn: string | null;
};

const KanbanDndStateContext = createContext<KanbanDndState>({ activeOverColumn: null });

export function useKanbanDndState() {
    return useContext(KanbanDndStateContext);
}

type Props = {
    children: ReactNode;
    moveCard?: (change: { item: IValues; toColumn: string }) => void;
    onMakeSpace?: (data: { index: number; direction: "up" | "down"; column: string }) => void;
    orderFieldKey: string;
    columnFieldKey: string;
    customOrderMode: boolean;
};

export default function KanbanDndContext({ children, moveCard, onMakeSpace, orderFieldKey, columnFieldKey, customOrderMode }: Props) {
    const pointerSensor = useSensor(PointerSensor, {
        activationConstraint: { distance: 5 },
    });
    const sensors = useSensors(pointerSensor);
    const cardHeight = useRef<number>(0);
    const [activeOverColumn, setActiveOverColumn] = useState<string | null>(null);
    const [overlayNode, setOverlayNode] = useState<HTMLElement | null>(null);
    const overlayWidth = useRef<number>(0);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        cardHeight.current = 0;
        const data = event.active.data.current;
        if (data?.type === "card") {
            const item = data.item as IValues;
            const cardEl = document.querySelector<HTMLElement>(`[data-card-hid="${item._hid}"]`);
            if (cardEl) {
                // Capture actual width and clone the card's inner content for the overlay
                overlayWidth.current = cardEl.getBoundingClientRect().width;
                const clone = cardEl.cloneNode(true) as HTMLElement;
                clone.style.transform = "";
                clone.style.maxHeight = "";
                clone.style.overflow = "";
                clone.style.opacity = "1";
                // Make the clone's card visible (the original hides via isDragging opacity)
                const card = clone.querySelector(".MuiCard-root") as HTMLElement | null;
                if (card) card.style.opacity = "1";
                setOverlayNode(clone);
            }

            // Collapse the dragged card's space immediately
            requestAnimationFrame(() => {
                const draggingElement = document.querySelector<HTMLElement>(".dragging");
                if (draggingElement) {
                    draggingElement.style.transition = "max-height 250ms ease-out";
                    draggingElement.style.maxHeight = "0px";
                    draggingElement.style.overflow = "hidden";
                }
            });
        }
    }, []);

    // onDragMove fires on EVERY pointer movement during a drag — equivalent to react-dnd's hover
    const handleDragMove = useCallback((event: DragMoveEvent) => {
        const { active, over } = event;
        if (!over || !active.data.current || active.data.current.type !== "card") return;

        const overData = over.data.current;
        if (!overData) return;

        // Track which column the pointer is over (for column highlight)
        if (overData.type === "column") {
            setActiveOverColumn(overData.value as string);
        } else if (overData.type === "card") {
            setActiveOverColumn(overData.column as string);
        }

        // Only run card-shifting logic when hovering over another card
        if (overData.type !== "card") return;

        const draggedItem = active.data.current.item as IValues;
        const hoverItem = overData.item as IValues;

        if (hoverItem._hid === draggedItem._hid) return;

        const draggedIndex = Number(draggedItem[orderFieldKey]);
        const myIndex = Number(hoverItem[orderFieldKey]);
        if (draggedIndex === myIndex) return;

        // Get the hovered card's DOM element via data attribute
        const hoverElement = document.querySelector<HTMLElement>(`[data-card-hid="${hoverItem._hid}"]`);
        if (!hoverElement) return;

        // Reset all cards
        document.querySelectorAll(".kanbanCard").forEach((element) => {
            const elem = element as HTMLElement;
            elem.style.transform = "translateY(0)";
            elem.style.transition = "transform 250ms ease-out, max-height 250ms ease-out";
        });

        // Keep the dragged card collapsed
        const draggingElement = document.querySelector<HTMLElement>(".dragging");
        if (draggingElement) {
            if (cardHeight.current <= 0) {
                const size = draggingElement.querySelector("div")?.getBoundingClientRect().height;
                if (size) {
                    cardHeight.current = size + 16;
                }
            }
            draggingElement.style.transition = "transform 250ms ease-out, max-height 250ms ease-out";
            draggingElement.style.maxHeight = "0px";
            draggingElement.style.overflow = "hidden";
        }

        if (!customOrderMode) return;

        let dragCardHeight = cardHeight.current > 0 ? cardHeight.current : 320;

        // Compute current pointer position
        const startY = (event.activatorEvent as PointerEvent).clientY;
        const currentY = startY + event.delta.y;

        // Determine rectangle on screen
        const hoverBoundingRect = hoverElement.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2 + hoverBoundingRect.top;

        // Move card downwards (pointer above middle)
        if (currentY < hoverMiddleY) {
            const col = hoverElement.parentElement;
            if (col) {
                let passed = false;
                for (const child of Array.from(col.children as HTMLCollectionOf<HTMLElement>)) {
                    if (child === hoverElement) {
                        passed = true;
                    }
                    if (passed) {
                        child.style.transform = `translateY(${dragCardHeight}px)`;
                    }
                }
            }
            onMakeSpace?.({ index: myIndex, direction: "down", column: String(hoverItem[columnFieldKey]) });
        }

        // Move card upwards (pointer below middle)
        if (currentY > hoverMiddleY) {
            const col = hoverElement.parentElement;
            if (col) {
                let passed = false;
                for (const child of Array.from(col.children as HTMLCollectionOf<HTMLElement>)) {
                    if (passed) {
                        child.style.transform = `translateY(${dragCardHeight}px)`;
                    }
                    if (child === hoverElement) {
                        passed = true;
                    }
                }
            }
            onMakeSpace?.({ index: myIndex, direction: "up", column: String(hoverItem[columnFieldKey]) });
        }
    }, [orderFieldKey, columnFieldKey, customOrderMode, onMakeSpace]);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        const { active, over } = event;
        cardHeight.current = 0;
        setOverlayNode(null);
        setActiveOverColumn(null);

        if (!over || !active.data.current || active.data.current.type !== "card") return;

        const draggedItem = active.data.current.item as IValues;
        const overData = over.data.current;
        if (!overData) return;

        // Resolve the target column: either directly a column, or derive from the card's column
        let toColumn: string | undefined;
        if (overData.type === "column") {
            toColumn = overData.value as string;
        } else if (overData.type === "card") {
            toColumn = overData.column as string;
        }

        if (toColumn && moveCard) {
            moveCard({ item: draggedItem, toColumn });
        }
    }, [moveCard]);

    return (
        <KanbanDndStateContext.Provider value={{ activeOverColumn }}>
            <DndContext
                sensors={sensors}
                onDragStart={handleDragStart}
                onDragMove={handleDragMove}
                onDragEnd={handleDragEnd}
            >
                {children}
                <DragOverlay dropAnimation={null}>
                    {overlayNode && (
                        <div
                            style={{ width: overlayWidth.current, opacity: 0.8 }}
                            ref={(node) => {
                                if (node && !node.hasChildNodes()) {
                                    node.appendChild(overlayNode);
                                }
                            }}
                        />
                    )}
                </DragOverlay>
            </DndContext>
        </KanbanDndStateContext.Provider>
    );
}
