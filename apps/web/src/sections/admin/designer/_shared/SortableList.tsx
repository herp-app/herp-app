import {
    DndContext,
    PointerSensor,
    closestCenter,
    useSensor,
    useSensors,
    type DragEndEvent,
} from '@dnd-kit/core';
import {
    SortableContext,
    arrayMove,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';

/**
 * Tiny vertical sortable list. Local DndContext, no cross-list pointer
 * tracking — just reorder by drag handle. Children get their own
 * `setNodeRef`/`style` from `useSortable` so the host can render the
 * row how it wants (handle position, body content, secondary actions).
 *
 * Used by the View Designer for actions / row-actions / item-actions and
 * for the table columns list. Sliding-out elements should appear
 * grabbable and visually distinct from the section headers, so a drag
 * handle on the row left edge + a wrapping `Paper`-like surface fall
 * out of using this helper consistently.
 */
export interface SortableListProps<T> {
    items: T[];
    /** Stable id for each item (defaults to `String(item)`). */
    getId: (item: T) => string;
    /** Called with the reordered array after a drop. */
    onReorder: (next: T[]) => void;
    /** Per-item render. `dragHandleProps` go on the chosen drag-handle element. */
    renderItem: (
        item: T,
        index: number,
        dragHandleProps: HTMLAttributes<HTMLElement>,
        rowProps: { ref: (el: HTMLElement | null) => void; style: CSSProperties; isDragging: boolean },
    ) => ReactNode;
}

export function SortableList<T>({ items, getId, onReorder, renderItem }: SortableListProps<T>) {
    const sensors = useSensors(
        // 5px activation distance — keeps row clicks (delete buttons,
        // text selection) from accidentally starting a drag.
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;
        const from = items.findIndex((it) => getId(it) === active.id);
        const to = items.findIndex((it) => getId(it) === over.id);
        if (from === -1 || to === -1) return;
        onReorder(arrayMove(items, from, to));
    };

    return (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map(getId)} strategy={verticalListSortingStrategy}>
                {items.map((item, index) => (
                    <SortableRow key={getId(item)} id={getId(item)}>
                        {(dragHandleProps, rowProps) => renderItem(item, index, dragHandleProps, rowProps)}
                    </SortableRow>
                ))}
            </SortableContext>
        </DndContext>
    );
}

function SortableRow({
    id,
    children,
}: {
    id: string;
    children: (
        dragHandleProps: HTMLAttributes<HTMLElement>,
        rowProps: { ref: (el: HTMLElement | null) => void; style: CSSProperties; isDragging: boolean },
    ) => ReactNode;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id });

    const style: CSSProperties = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
    };

    // Spread to the drag handle only — keeps surrounding clickable
    // children (delete button, switches) free of drag activation.
    const dragHandleProps = { ...attributes, ...(listeners ?? {}) } as HTMLAttributes<HTMLElement>;
    return <>{children(dragHandleProps, { ref: setNodeRef as (el: HTMLElement | null) => void, style, isDragging })}</>;
}
