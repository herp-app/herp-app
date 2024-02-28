import { Box, Typography } from "@mui/material"
import { useRef } from "react";
import { useDrop } from "react-dnd";
import { IValues } from "../../../app/IApp";
import T from "../../translation/Translation";
import { IViewKanban, IViewProps } from "../IView";
import { useViewDispatch } from "../ViewContext";

type ColumnProps = {
    value: string;
    label: string;
    kanban: IViewKanban;
    columnWidth: number;
    moveCard?: (change: {item: IValues, toColumn: string}) => void;
    children?: React.ReactNode;
    scrollColumnsSeparately?: boolean;
} & IViewProps;

export default function ViewKanbanColumn(props: ColumnProps) {
    const { value, label, children, moveCard, scrollColumnsSeparately } = props;
    const dispatchViewState = useViewDispatch();
    const ref = useRef<HTMLDivElement>(null);

    const [{ isOver }, drop] = useDrop(() => ({
        accept: "card",
        drop: (item: IValues) => {
            if (moveCard) moveCard({
                item: item,
                toColumn: value,
            });
        },
        collect: monitor => ({
            isOver: !!monitor.isOver(),
        }),
    }));

    drop(ref);

    return <Box
        sx={{
            backgroundColor: isOver ? "background.paper" : "none",
            padding: 1,
            height: "100%",
            flex: 1,
        }}
        onClick={() => dispatchViewState({type: "SELECTION_CLEAR"})}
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
                ref={ref}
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