import type { IValues } from "herp-types";
import { Box } from "@mui/material";
import { useEffect, useRef } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useAtomValue, useSetAtom } from "jotai";
import { viewConfigAtom, clearViewSelectionAtom, setViewSelectionAtom } from "../ViewContext";
import DragBox from "../../../ui/components/DragBox";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { useKanbanDndState } from "./KanbanDndContext";
import { getHid } from "../../../utils/helper";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { canOpenInNewTab, isNewTabClick, preventMiddleScroll } from "../../../app/tabs/newTabClick";
import styles from "./ViewKanbanCard.module.css";

/**
 * @file Card of the kanban view: one draggable item. A click opens it in the edit sidebar; a
 * Cmd/Ctrl-click or middle click opens its first item action in a new tab. The card is the kit's
 * card look (1px divider border, 4px corners, no shadow; a light shadow on hover, the readable blue
 * outline when selected), the drag handle shows on hover; with the ⋮ menu the content keeps its
 * corner free, so no field runs under it.
 */


type Props = {
    children: React.ReactNode;
    item: IValues;
    column: string;
    /** The card carries the ⋮ menu at its top-right corner: the content keeps that corner free. */
    hasActions?: boolean;
}

export default function ViewKanbanCard(props: Props) {
    const { children, item, column, hasActions } = props;
    const ref = useRef<HTMLDivElement>(null);
    const selection = useViewSelection();
    const setSelection = useSetAtom(setViewSelectionAtom);
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const configuration = useAtomValue(viewConfigAtom);
    const hid = getHid(item._hid);
    const isSelected = selection.isSelected(hid);
    const { openInNewTab } = useTabNavigate();
    const firstAction = configuration.viewType.kanban?.itemActions?.[0];
    const newTabActive = !selection.active && !!firstAction && canOpenInNewTab(firstAction);

    const openFirstActionInNewTab = (e: React.MouseEvent): boolean => {
        if (!newTabActive || !firstAction || !isNewTabClick(e)) return false;
        e.stopPropagation();
        openInNewTab(firstAction, { item: { _hid: hid } });
        return true;
    };

    // Normal mode: a click opens the card in the edit sidebar (one card at a
    // time, clicking it again closes). Selection mode ("Select multiple" or a
    // picker): a click toggles the entry, a double-click selects and applies
    // it — the sidebar stays closed.
    const cardSelect = (id: string, detail: number) => {
        if (selection.onEntryClick(id, detail)) {
            return;
        }
        // Normal mode: only the first click of a sequence acts, so a quick
        // double-click does not open and immediately close the sidebar.
        if (detail > 1) return;
        if (!configuration.viewType.kanban?.editForm) return;
        if (isSelected) {
            clearSelection();
        } else {
            setSelection([id]);
        }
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
            <div
                className={styles.card}
                data-selected={isSelected ? "" : undefined}
                data-dragging={isDragging ? "" : undefined}
                onClick={(e) => {
                    e.stopPropagation();
                    if (e.detail <= 1 && openFirstActionInNewTab(e)) return;
                    cardSelect(hid, e.detail);
                }}
                onAuxClick={openFirstActionInNewTab}
                onMouseDown={(e) => preventMiddleScroll(e, newTabActive)}
            >
                {selection.active && <Box sx={{ position: "absolute", top: 4, left: 4, zIndex: 2 }}>
                    <SelectionControl
                        checked={isSelected}
                        single={selection.single}
                        disabled={!isSelected && selection.limitReached}
                        onChange={() => selection.toggle(hid)}
                    />
                </Box>}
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
                        // Leave the top-left corner to the selection control.
                        left: selection.active ? 40 : 0,
                        right: 0,
                    }}
                    className={styles.dragger}
                >
                    <DragBox />
                </Box>
                <div className={styles.content} data-selection={selection.active ? "" : undefined} data-actions={hasActions ? "" : undefined}>
                    {children}
                </div>
            </div>
        </Box>
    </Box>
}
