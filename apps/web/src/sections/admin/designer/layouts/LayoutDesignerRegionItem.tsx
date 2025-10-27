import type { ILayoutDesignerElements} from "./LayoutDesignerContext";
import type { ReactNode } from "react";
import { useDrag } from "react-dnd";
import { Box } from "@mui/material";
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';

type RegionProps = {
    item: ILayoutDesignerElements;
    children: ReactNode;
}

export default function LayoutDesignerRegionItem(props: RegionProps) {
    const {item} = props;

    const [, drag, preview] = useDrag(
        () => ({
          type: "field",
          item,
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0.2 : 1,
            dragging: !!monitor.isDragging(),
          })
        }),
        [item],
    );

    return <Box 
        ref={preview}
        sx={{
            background: "rgba(255,255,255,0.05)",
            display: "flex",
            verticalAlign: "center",
            width: "100%",
            borderRadius: "3px",
            alignItems: "center",
            pr: 2,
            mb:2,
        }}
    >
        <Box  ref={drag} sx={{cursor: "move"}}>
            <DragIndicatorIcon />
        </Box>
        <Box sx={{flexGrow: 1}}>
            {props.children}
        </Box>
    </Box>
}