import type { LayoutPath } from "../LayoutDesignerContext";
import type { ILayoutColumn } from "herp-types";
import { Box, Grid, IconButton } from "@mui/material";
import { useState } from "react";
import { useLayoutDesignerDispatch, useLayoutDesignerState } from "../LayoutDesignerContext";
import LayoutDesignerRegion from "../LayoutDesignerRegion";
import LayoutDesignerRows from "../LayoutDesignerRows";
import AddIcon from '@mui/icons-material/Add';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import LayoutDesignerColumnSettings from "./LayoutDesignerColumnSettings";
import { get } from "lodash";
import { getUntrackedObject } from "react-tracked";
import LayoutDesignerFieldset from "../LayoutDesignerFieldset";

type ColumnProps = {
    columnsLength: number;
    path: LayoutPath;
    index: number;
    disableSizeControls?: boolean;
    disableAddControls?: boolean;
    disableDelete?: boolean;
    disableEdit?: boolean
}
export default function LayoutDesignerColumn (props: ColumnProps) {
    const {index, path, columnsLength, disableSizeControls, disableAddControls, disableDelete, disableEdit} = props;
    const dispatch = useLayoutDesignerDispatch();
    const [open, setOpen] = useState(false);
    const {layout, hideLayoutControls} = useLayoutDesignerState();
    const col = get(layout, [...path, "columns", index.toString()]) as ILayoutColumn;


    const addColumnBefore = (index: number) => {
        dispatch({
            type: "ADD_COLUMN",
            path: [...path, "columns"],
            index,
            position: "before",
        })
    }

    const resizeColumnLeft = (index: number) => {
        dispatch({
            type: "RESIZE_COLUMN",
            path: [...path, "columns"],
            index,
            direction: "left",
        })
    }

    const addColumnAfter = (index: number) => {
        dispatch({
            type: "ADD_COLUMN",
            path: [...path, "columns"],
            index,
            position: "after",
        })
    }

    const resizeColumnRight = (index: number) => {
        dispatch({
            type: "RESIZE_COLUMN",
            path: [...path, "columns"],
            index,
            direction: "right",
        })
    }

    const deleteColumn = (index: number) => {
        dispatch({
            type: "DELETE_COLUMN",
            path: [...path, "columns"],
            index,
        })
    }
    
    return <>
        <Grid
            item
            xs={col.size}
        >
            <Box
                sx={{
                    minHeight: 80,
                    height: "100%",
                    position: "relative",
                    display: "flex",
                    alignItems: "stretch",
                    ":hover > .actionBox": {
                        opacity: 1,
                    }
                }}
            > 
                <Box
                    sx={{
                        position: "absolute",
                        zIndex: 999,
                        left: 0,
                        top: 0,
                        height: "100%",
                        width: 5,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexDirection: "column",
                        opacity: 0,
                    }}
                    className={"actionBox"}
                >
                    {!disableAddControls && !hideLayoutControls && <IconButton size="small"  onClick={() => addColumnBefore(index)}>
                        <AddIcon />
                    </IconButton >}
                    {index !== 0 && !disableSizeControls && !hideLayoutControls && <IconButton size="small"  onClick={() => resizeColumnLeft(index)}>
                        <ChevronLeftIcon />
                    </IconButton >}
                </Box>

                <Box
                    sx={{
                        height: "100%",
                        width: "100%",
                        display: "flex",
                        alignContent: "stretch",
                        flexDirection: "column",
                        gap: 2,
                    }}
                >
                    {col.content.region && <LayoutDesignerRegion key={col.content.region.name} name={col.content.region.name} />}
                
                    {col.content.rows && !col.component && (col.content.rows.length > 0 || columnsLength > 1) && <Box
                        sx={{
                            border: "3px solid SlateGrey",
                            borderRadius: "10px",
                            p: 1,
                        }}
                    >
                        <LayoutDesignerRows
                            path={[...path, "columns", index.toString(), "content"]} 
                            disableAddRow={!!col.component}
                        />
                    </Box>}

                    {col.component?.fieldset && col.content.rows && <Box
                        sx={{
                            border: "3px solid SlateGrey",
                            borderRadius: "10px",
                            p: 1,
                        }}
                    >
                        <LayoutDesignerFieldset path={[...path, "columns", index.toString()]} />
                    </Box>}
                </Box>

                
                <Box
                    sx={{
                        position: "absolute",
                        top: 0,
                        right: 0,
                        opacity: 0,
                    }}
                    className={"actionBox"}
                >
                    {!disableEdit && !hideLayoutControls && <IconButton onClick={() => setOpen(true)}>
                        <EditIcon />
                    </IconButton>}
                    {!disableDelete && !hideLayoutControls && <IconButton onClick={() => deleteColumn(index)}>
                        <DeleteIcon />
                    </IconButton>}
                </Box>


                <Box
                    sx={{
                        position: "absolute",
                        zIndex: 999,
                        right: 0,
                        top: 0,
                        height: "100%",
                        width: 5,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexDirection: "column",
                        opacity: 0,
                    }}
                    className={"actionBox"}
                >
                    {!disableAddControls && !hideLayoutControls && <IconButton size="small"  onClick={() => addColumnAfter(index)}>
                        <AddIcon />
                    </IconButton>}
                    {index < columnsLength - 1 && !disableSizeControls && !hideLayoutControls && <IconButton size="small"  onClick={() => resizeColumnRight(index)}>
                        <ChevronRightIcon />
                    </IconButton >}
                </Box>
            </Box>
        </Grid>
        <LayoutDesignerColumnSettings
            path={[...path, "columns", index.toString()]}
            open={open}
            onClose={() => setOpen(false)}
            column={getUntrackedObject(col) as ILayoutColumn}
        />
    </>
}