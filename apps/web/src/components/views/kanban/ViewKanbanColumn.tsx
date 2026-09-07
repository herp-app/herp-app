import type { IViewKanban, IViewProps } from "herp-types";
import { Box, Typography } from "@mui/material"
import { useDroppable } from "@dnd-kit/core";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { clearViewSelectionAtom, viewSelectionAtom } from "../ViewContext";
import { useKanbanDndState } from "./KanbanDndContext";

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
            backgroundColor: isOver ? "background.paper" : "none",
            padding: 1,
            height: "100%",
            flex: 1,
        }}
        // Clicking the column background closes the edit sidebar. A checked
        // multi selection must survive such clicks.
        onClick={() => { if (!selectionMode) clearSelection(); }}
    >
        <Box
            sx={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
            }}
        >
            <Box sx={{mb: 2}}>
                <Typography variant="h5"><T>{label}</T></Typography>
            </Box>

            <Box
                ref={setNodeRef}
                sx={{
                    overflow: scrollColumnsSeparately ? "auto" : "visible",
                    scrollbarWidth: "thin",
                    scrollbarColor: `grey transparent`,
                    flexGrow: 1,
                    ml: -1,
                    mr: -1,
                    p: 1,
                    "::-webkit-scrollbar": {
                        background: "transparent",
                        width: "6px",
                    },
                    "::-webkit-scrollbar-thumb": {
                        background: "grey",
                        borderRadius: "3px 3px",
                    },
                }}
            >
                {children}
            </Box>
        </Box>
    </Box>
}
