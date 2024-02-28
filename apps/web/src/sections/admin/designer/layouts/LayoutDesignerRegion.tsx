import { useDrop } from "react-dnd";
import { Box } from "@mui/material";
import { useLayoutDesignerState } from "./LayoutDesignerContext";
import React from "react";
import LayoutDesignerRegionItem from "./LayoutDesignerRegionItem";
import { getUntrackedObject } from "react-tracked";

type RegionProps = {
    name: string;
}

export default function LayoutDesignerRegion(props: RegionProps) {
    const {name} = props;
    const {elements, onPlace} = useLayoutDesignerState();
    const [{ isOver }, drop] = useDrop(() => ({
        accept: "field",
        collect: monitor => ({
            isOver: !!monitor.isOver({ shallow: true }),
        }),
        drop: (item: unknown, monitor) => {
            const didDrop = monitor.didDrop();
            if (didDrop) {
                return
            }
            onPlace({region: name, item});
        },
    }));

    const untrackedElements = getUntrackedObject(elements);

  return <Box 
        ref={drop}
        sx={{
            background: isOver ? "SlateGrey" : "DarkSlateGrey",
            width: "100%",
            height: "100%",
            borderRadius: "5px",
            p: 2,
        }}
    >
        {name}

        {(untrackedElements ? untrackedElements : elements).filter(elem => elem.region === name).map((elem, index) => {
            return <LayoutDesignerRegionItem item={elem} key={elem.id}>
                {elem.component}
            </LayoutDesignerRegionItem>;
        })}
    </Box>
}