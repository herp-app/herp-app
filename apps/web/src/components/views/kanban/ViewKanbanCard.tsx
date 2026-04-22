import type { IValues } from "herp-types";
import { Box, Card, CardContent} from "@mui/material";
import { useEffect, useRef } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewConfigAtom, selectViewItemAtom } from "../ViewContext";
import DragBox from "../../../ui/components/DragBox";
import { useKanbanDndState } from "./KanbanDndContext";


type Props = {
    children: React.ReactNode;
    item: IValues;
    column: string;
}

export default function ViewKanbanCard(props: Props) {
    const { children, item, column } = props;
    const ref = useRef<HTMLDivElement>(null);
    const selectItem = useSetAtom(selectViewItemAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const configuration = useAtomValue(viewConfigAtom);

    const cardSelect = (id: string) => {
        if (!configuration.viewType.kanban?.editForm) return;
        selectItem(id);
    }

    const { setNodeRef: setDropRef } = useDroppable({
        id: `kanban-card-${item._hid}`,
        data: {
            type: "card",
            item,
            column,
        },
    });

    const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
        id: `kanban-card-drag-${item._hid}`,
        data: {
            type: "card",
            item,
        },
    });

    const { activeOverColumn } = useKanbanDndState();
    const anyDragActive = activeOverColumn !== null || isDragging;

    useEffect(() => {
        // Reset all styles on rerender, but not while any drag is active
        // (DOM manipulation in onDragMove sets transforms/maxHeight directly)
        if (ref.current && !anyDragActive) {
            ref.current.style.transform = "translateY(0)";
            ref.current.style.maxHeight = "500px";
            ref.current.style.transition = "transform 0ms ease, max-height 0ms ease";
        }
    });

    // Combine drop ref with our element ref
    const setRefs = (node: HTMLDivElement | null) => {
        (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
        setDropRef(node);
    };

    return <Box ref={setRefs}
        data-card-hid={item._hid}
        className={`kanbanCard ${isDragging ? "dragging" : ""}`}
    >
        <Box
            sx={{
                position: "relative",
                width: "100%",
                mb: 2,
            }}
        >
            <Card
                sx={{
                    opacity: isDragging ? 0 : 1,
                    position: "relative",
                    "& .dragger > div": {
                        opacity: 0,
                    },
                    "&:hover .dragger > div": {
                        opacity: 1,
                    }
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    cardSelect(item._hid.toString());
                }}
                elevation={selected && selected.length === 1 && selected[0] === item._hid.toString() ? 8 : 1}
            >
                <Box
                    ref={setDragRef}
                    {...listeners}
                    {...attributes}
                    sx={{
                        cursor: isDragging ? "grabbing" : "grab",
                        display: "flex",
                        justifyContent: "center",
                        p: 1,
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                    }}
                    className="dragger"
                >
                    <DragBox />
                </Box>
                <CardContent>
                    {children}
                </CardContent>
            </Card>
        </Box>
    </Box>
}
