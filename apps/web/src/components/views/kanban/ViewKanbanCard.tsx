import { Box, Card, CardContent} from "@mui/material";
import { useEffect, useRef } from "react";
import { useDrag, useDrop } from "react-dnd";
import { IValues } from "../../../app/IApp";
import type { Identifier } from 'dnd-core'
import { useViewDispatch, useViewState } from "../ViewContext";
import DragBox from "../../../ui/components/DragBox";


type Props = {
    children: React.ReactNode;
    item: IValues;
    orderFieldKey: string;
    columnKey: string;
    onMakeSpace?: (data: {index: number, direction: "up" | "down", column: string}) => void;
}

export default function ViewKanbanCard(props: Props) {
    const { children, item, orderFieldKey, columnKey, onMakeSpace} = props;
    const ref = useRef<HTMLDivElement>(null);
    const cardHeight = useRef<number>(0);
    const dispatchViewState = useViewDispatch();
    const {selected, configuration, query} = useViewState();
    const customOrderMode = !!(query.sort && query.sort[orderFieldKey]);

    const cardSelect = (id: string) => {
        if (!configuration.viewType.kanban?.editForm) return;
        dispatchViewState({
            type: "SELECT",
            id
        });
    }

    useEffect(() => {
        // Reset all styles on rerender
        if (ref.current) {
            ref.current.style.transform = "translateY(0)";
            ref.current.style.maxHeight = "500px";
            ref.current.style.transition = "transform 0ms ease, max-height 0ms ease";
        }
    });

    const [{ handlerId }, drop] = useDrop<
        IValues,
        void,
        { handlerId: Identifier | null }
    >(() => (
        {
            accept: "card",
            collect(monitor) {
                return {
                    handlerId: monitor.getHandlerId(),
                }
            },
            drop() {
                cardHeight.current = 0
            },
            hover(draggedItem, monitor) {
                if (!monitor.isOver()) {
                    return;
                }

                // This Card is the drop card, not the dragged card
                if (!ref.current) {
                    return
                }
                const draggedIndex: number = Number(draggedItem[orderFieldKey]);
                const myIndex: number = Number(item[orderFieldKey]);
                
                // Don't replace items with themselves
                if (draggedIndex === myIndex) {
                    return
                }
                
                // Determine rectangle on screen
                const hoverBoundingRect = ref.current?.getBoundingClientRect();
                // Get vertical middle
                const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2 + hoverBoundingRect.top;
                // Determine mouse position
                const clientOffset = monitor.getClientOffset();
                // Get pixels to the top
                const hoverClientY = clientOffset ? clientOffset.y : 0;
                // Only perform the move when the mouse has crossed half of the items height
                // When dragging downwards, only move when the cursor is below 50%
                // When dragging upwards, only move when the cursor is above 50%

                // skip functionality on hovering over own item
                if (item._hid === draggedItem._hid) {
                    return;
                }

                // reset all cards
                document.querySelectorAll(".kanbanCard").forEach((element) => {
                    const elem = element as HTMLElement;
                    elem.style.transform = `translateY(0)`;
                    elem.style.transition = "transform 250ms ease-out, max-height 250ms ease-out";
                });


                let dragCardHeight = cardHeight.current > 0 ? cardHeight.current : 320;
                
                let draggingElement = document.querySelector<HTMLElement>(".dragging");
                if (draggingElement) {
                    if (cardHeight.current >= 0) {
                        const size = draggingElement.querySelector("div")?.getBoundingClientRect().height;
                        if (size) {
                            dragCardHeight = size + 16;
                            cardHeight.current = dragCardHeight;
                        }
                    }
                    draggingElement.style.transition = "transform 250ms ease-out, max-height 250ms ease-out";
                    draggingElement.style.maxHeight = "0px";
                    draggingElement.style.overflow = "hidden";
                }

                if (!customOrderMode) {
                    return;
                }

                // Move card downwards
                if (hoverClientY < hoverMiddleY) {
                    if (ref.current) {
                        const hoverCard = ref.current;
                        const col = hoverCard.parentElement;
                        if (col) {
                            let passed = false;
                            for (const [index, child] of Array.from(col.children as HTMLCollectionOf<HTMLElement>).entries()) {
                                if (child === hoverCard && index !== col.children.length) {
                                    passed = true;
                                }
                                if (passed) {
                                    child.style.transform = `translateY(${dragCardHeight}px)`
                                }
                            }
                        }
                        if (onMakeSpace) onMakeSpace({index: myIndex, direction: "down", column: String(item[columnKey])});
                    }
                }


                // Move card upwards
                if (hoverClientY > hoverMiddleY) {
                    if (ref.current) {
                        const hoverCard = ref.current;
                        const col = hoverCard.parentElement;
                        if (col) {
                            let passed = false;
                            for (const [, child] of Array.from(col.children as HTMLCollectionOf<HTMLElement>).entries()) {
                                if (passed) {
                                    child.style.transform = `translateY(${dragCardHeight}px)`
                                }
                                // passing card should keep translateY(0) so passed = false is set after if(passed)
                                if (child === hoverCard) {
                                    passed = true;
                                }
                            }
                        }

                        if (onMakeSpace) onMakeSpace({index: myIndex, direction: "up", column: String(item[columnKey])});
                    }
                }
            },
        }),
        [item[orderFieldKey], item[columnKey], customOrderMode]
    );

    const [{ opacity, dragging }, drag, dragPreview] = useDrag(
        () => ({
          type: "card",
          item: {
            ...item,
        },
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0 : 1,
            dragging: !!monitor.isDragging(),
          }),
        }),
        [item[orderFieldKey]]
    );

    drop(dragPreview(ref));

    return <Box ref={ref} 
        className={`kanbanCard ${dragging ? "dragging" : ""}`}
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
                    opacity,
                    position: "relative",
                    "& .dragger > div": {
                        opacity: 0,
                    },
                    "&:hover .dragger > div": {
                        opacity: 1,
                    }
                }}
                data-handler-id={handlerId}
                onClick={(e) => {
                    e.stopPropagation();
                    cardSelect(item._hid.toString());
                }}
                elevation={selected && selected.length === 1 && selected[0] === item._hid.toString() ? 8 : 1}
            >
                {/* <Box sx={{position: "absolute", top: 0, left: 0,}}>
                    <>#{item[orderFieldKey]}</>
                </Box> */}
                <Box
                    ref={drag}
                    sx={{
                        cursor: dragging ? "grabbing" : "grab",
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