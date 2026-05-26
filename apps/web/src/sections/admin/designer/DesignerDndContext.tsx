import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useState } from "react";
import {
    DndContext,
    PointerSensor,
    KeyboardSensor,
    useSensor,
    useSensors,
    DragOverlay,
    type DragStartEvent,
    type DragEndEvent,
} from "@dnd-kit/core";

type OnDesignerDrop = (activeData: Record<string, unknown>, overId: string, overData: Record<string, unknown>) => void;

type DesignerDndCallbacks = {
    onDrop: OnDesignerDrop;
};

const DesignerDndCallbacksContext = createContext<DesignerDndCallbacks>({
    onDrop: () => {},
});

export function useDesignerDndCallbacks() {
    return useContext(DesignerDndCallbacksContext);
}

type Props = {
    children: ReactNode;
    onDrop?: OnDesignerDrop;
    dragOverlay?: (activeData: Record<string, unknown> | null) => ReactNode;
};

export default function DesignerDndContext({ children, onDrop, dragOverlay }: Props) {
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);

    const pointerSensor = useSensor(PointerSensor, {
        activationConstraint: { distance: 5 },
    });
    const keyboardSensor = useSensor(KeyboardSensor);
    const sensors = useSensors(pointerSensor, keyboardSensor);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        setActiveDragData((event.active.data.current as Record<string, unknown>) ?? null);
    }, []);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        setActiveDragData(null);
        const { active, over } = event;
        if (!over || !active.data.current) return;

        // Only accept "field" type drags
        if (active.data.current.type !== "field") return;

        const activeData = active.data.current as Record<string, unknown>;
        const overData = (over.data.current ?? {}) as Record<string, unknown>;

        onDrop?.(activeData, over.id as string, overData);
    }, [onDrop]);

    return (
        <DesignerDndCallbacksContext.Provider value={{ onDrop: onDrop ?? (() => {}) }}>
            <DndContext
                sensors={sensors}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
            >
                {children}
                <DragOverlay>
                    {dragOverlay ? dragOverlay(activeDragData) : null}
                </DragOverlay>
            </DndContext>
        </DesignerDndCallbacksContext.Provider>
    );
}
