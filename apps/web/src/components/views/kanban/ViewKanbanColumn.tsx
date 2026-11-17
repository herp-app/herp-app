import type { IViewKanban, IViewProps } from "herp-types";
import { Box } from "@mui/material"
import { Text } from "herp-ui"
import styles from "./ViewKanbanColumn.module.css"
import { useDroppable } from "@dnd-kit/core";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { clearViewSelectionAtom, viewSelectionAtom } from "../ViewContext";
import { useKanbanDndState } from "./KanbanDndContext";

/**
 * @file A column of the kanban view: a lane on the paper tint (set apart from the toolbar above, the
 * white cards lie on it), a drop target with its title (heading style) and its cards, scrolling on
 * its own when the view scrolls per column; while a card is dragged over it the lane takes the
 * selected tint. A click on the column ground closes the
 * edit sidebar (not in selection mode).
 */

type ColumnProps = {
    value: string;
    label: string;
    kanban: IViewKanban;
    columnWidth: number;
    children?: React.ReactNode;
    scrollColumnsSeparately?: boolean;
} & IViewProps;

export default function ViewKanbanColumn(props: ColumnProps) {
    const { value, label, children, scrollColumnsSeparately } = props;
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const selectionMode = useAtomValue(viewSelectionAtom);
    const { activeOverColumn } = useKanbanDndState();

    const { setNodeRef } = useDroppable({
        id: `kanban-column-${value}`,
        data: {
            type: "column",
            value,
        },
    });

    // Highlight when pointer is over this column — including when over cards inside it
    const isOver = activeOverColumn === value;

    return <Box
        sx={{
            padding: 1,
            height: "100%",
            flex: 1,
        }}
        // Clicking the column background closes the edit sidebar. A checked
        // multi selection must survive such clicks.
        onClick={() => { if (!selectionMode) clearSelection(); }}
    >
        <div className={styles.lane} data-over={isOver ? "" : undefined}>
            <Text variant="heading" component="h2" className={styles.title}><T>{label}</T></Text>

            <div
                ref={setNodeRef}
                className={styles.cards}
                data-scroll={scrollColumnsSeparately ? "" : undefined}
            >
                {children}
            </div>
        </div>
    </Box>
}
