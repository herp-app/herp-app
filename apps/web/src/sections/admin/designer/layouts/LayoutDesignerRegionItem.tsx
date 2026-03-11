import type { ILayoutDesignerElements} from "./LayoutDesignerContext";
import type { ReactNode } from "react";
import { useDraggable } from "@dnd-kit/core";
import { Box } from "@mui/material";
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { useLayoutDesignerState } from "./LayoutDesignerContext";

type RegionProps = {
    item: ILayoutDesignerElements;
    children: ReactNode;
}

export default function LayoutDesignerRegionItem(props: RegionProps) {
    const {item} = props;
    const {disableDrag} = useLayoutDesignerState();

    const {attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging} = useDraggable({
        id: `region-item-${item.id}`,
        data: { type: "field", item },
        disabled: disableDrag,
    });

    return <Box
        ref={setNodeRef}
        sx={{
            background: "rgba(255,255,255,0.05)",
            display: "flex",
            verticalAlign: "center",
            width: "100%",
            borderRadius: "3px",
            alignItems: "center",
            pr: 2,
            opacity: isDragging ? 0.2 : 1,
        }}
    >
        {!disableDrag && <Box
            ref={setActivatorNodeRef}
            {...listeners}
            {...attributes}
            sx={{cursor: "move"}}
        >
            <DragIndicatorIcon />
        </Box>}
        <Box sx={{flexGrow: 1}}>
            {props.children}
        </Box>
    </Box>
}
