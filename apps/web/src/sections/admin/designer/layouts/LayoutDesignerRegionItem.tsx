import type { ILayoutDesignerElements} from "./LayoutDesignerContext";
import type { ReactNode } from "react";
import { useRef } from "react";
import { useDrag } from "react-dnd";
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
    const ref = useRef<HTMLDivElement>(null);

    const [, drag, preview] = useDrag(
        () => ({
          type: "field",
          item,
          canDrag: !disableDrag,
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0.2 : 1,
            dragging: !!monitor.isDragging(),
          })
        }),
        [item, disableDrag],
    );

    preview(ref);

    return <Box
        ref={ref}
        sx={{
            background: "rgba(255,255,255,0.05)",
            display: "flex",
            verticalAlign: "center",
            width: "100%",
            borderRadius: "3px",
            alignItems: "center",
            pr: 2,
        }}
    >
        {!disableDrag && <Box ref={drag} sx={{cursor: "move"}}>
            <DragIndicatorIcon />
        </Box>}
        <Box sx={{flexGrow: 1}}>
            {props.children}
        </Box>
    </Box>
}
