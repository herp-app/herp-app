import type { ILayoutDesignerElements } from "./LayoutDesignerContext";
import { Fragment } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Box } from "@mui/material";
import { useLayoutDesignerState } from "./LayoutDesignerContext";
import LayoutDesignerRegionItem from "./LayoutDesignerRegionItem";
import { getUntrackedObject } from "react-tracked";

type RegionProps = {
    name: string;
}

function RegionDropZone({ regionName, targetItem, position }: {
    regionName: string;
    targetItem: ILayoutDesignerElements;
    position: "before" | "after";
}) {
    const { disableDrag } = useLayoutDesignerState();

    const { setNodeRef, isOver } = useDroppable({
        id: `dropzone-${regionName}-${targetItem.id}-${position}`,
        data: {
            type: "reorder-zone",
            regionName,
            targetItemId: targetItem.id,
            position,
        },
        disabled: disableDrag,
    });

    return <Box ref={setNodeRef} sx={{ py: 0.5 }}>
        <Box sx={{
            height: 2,
            background: isOver ? "#90caf9" : "transparent",
            borderRadius: 1,
            transition: "background 0.15s",
        }} />
    </Box>;
}

export default function LayoutDesignerRegion(props: RegionProps) {
    const {name} = props;
    const {elements} = useLayoutDesignerState();

    const { setNodeRef, isOver } = useDroppable({
        id: `region-${name}`,
        data: {
            type: "region",
            regionName: name,
        },
    });

    const untrackedElements = getUntrackedObject(elements);
    const filteredElements = (untrackedElements ? untrackedElements : elements).filter(elem => elem.region === name);

    return <Box
        ref={setNodeRef}
        sx={{
            background: isOver ? "SlateGrey" : "DarkSlateGrey",
            width: "100%",
            height: "100%",
            borderRadius: "5px",
            p: 2,
        }}
    >
        {name}

        {filteredElements.map((elem, index) => {
            return <Fragment key={elem.id}>
                {index === 0 && <RegionDropZone regionName={name} targetItem={elem} position="before" />}
                <LayoutDesignerRegionItem item={elem}>
                    {elem.component}
                </LayoutDesignerRegionItem>
                <RegionDropZone regionName={name} targetItem={elem} position="after" />
            </Fragment>;
        })}
    </Box>
}
