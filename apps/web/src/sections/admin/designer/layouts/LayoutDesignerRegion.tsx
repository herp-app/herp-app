import type { ILayoutDesignerElements } from "./LayoutDesignerContext";
import { Fragment } from "react";
import { useDrop } from "react-dnd";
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
    const { onReorder, onPlace, elements, disableDrag } = useLayoutDesignerState();

    const [{ isOver }, drop] = useDrop(() => ({
        accept: "field",
        collect: monitor => ({
            isOver: !!monitor.isOver({ shallow: true }),
        }),
        drop: (dragItem: any, monitor) => {
            if (monitor.didDrop()) return;
            if (dragItem.id === targetItem.id) return;

            const isExisting = elements.some(e => e.id === dragItem.id);
            if (!isExisting && onPlace) {
                onPlace({ region: regionName, item: dragItem });
                onReorder?.(dragItem.id, targetItem.id, position);
            } else if (onReorder) {
                onReorder(dragItem.id, targetItem.id, position);
            }
        },
        canDrop: (dragItem: any) => !disableDrag && dragItem.id !== targetItem.id,
    }), [targetItem, position, regionName, onReorder, onPlace, elements, disableDrag]);

    return <Box ref={drop} sx={{ py: 0.5 }}>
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
    const {elements, onPlace} = useLayoutDesignerState();
    const [{ isOver }, drop] = useDrop(() => ({
        accept: "field",
        collect: monitor => ({
            isOver: !!monitor.isOver({ shallow: true }),
        }),
        drop: (item: unknown, monitor) => {
            if (monitor.didDrop()) {
                return
            }
            onPlace({region: name, item});
        },
    }));

    const untrackedElements = getUntrackedObject(elements);
    const filteredElements = (untrackedElements ? untrackedElements : elements).filter(elem => elem.region === name);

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
