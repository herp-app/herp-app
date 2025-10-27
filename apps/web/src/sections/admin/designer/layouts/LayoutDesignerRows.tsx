import type { ILayoutRow } from "herp-types"
import type { LayoutPath } from "./LayoutDesignerContext";
import { Box, Grid, IconButton } from "@mui/material";
import { get } from "lodash";
import { useLayoutDesignerDispatch, useLayoutDesignerState } from "./LayoutDesignerContext";
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import LayoutDesignerColumns from "./LayoutDesignerColumns";
import LayoutDesignerTabs from "./LayoutDesignerTabs";

type RowsProps = {
    path: LayoutPath;
    disableAddRow?: boolean;
}

export default function LayoutDesignerRows(props: RowsProps) {
    const {path} = props;
    const {layout} = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const rows = get(layout, [...path, "rows"]) as Array<ILayoutRow>;
    const disableAddRow = rows.length === 1 && rows[0].component ? true :  props.disableAddRow;
    const addRow = (index: number) => {
        dispatch({
            type: "ADD_ROW",
            path: [...path, "rows"],
            afterIndex: index,
        })
    }

    // It can be that path updates faster then layouts. Then the get results in undefined till the next rerendering.
    if (!rows) {
        return null;
    }

    return <Box sx={{p: 1}}>
        <Grid 
        container 
        spacing={2}
        sx={{
            height: "calc(100% + 16px)",
        }}
    >
        {rows.map((row, index) => <Grid
            item
            key={row._hid.toString()}
            xs={12}
        > 
            <Box
                sx={{
                    height: "100%",
                    // border: "3px solid DarkSlateGrey",
                    // borderRadius: "10px",
                    // p: 1,
                }}
            >
                {!row.component && <LayoutDesignerColumns path={[...path, "rows", index.toString()]} />}
                {row?.component?.tabs && <LayoutDesignerTabs path={[...path, "rows", index.toString()]} tabs={row.component.tabs} />}

            </Box>

            {!disableAddRow && <Box
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "100%",
                }}
            >
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 200,
                        minHeight: 16,
                        position: "relative",
                        transform: "translateY(16px)",
                        "button": {
                            opacity: 0,
                        },
                        ":hover button": {
                            opacity: 1,
                        }
                    }}
                >


                    <Box
                        sx={{
                            position: "absolute",
                            zIndex: 999,
                        }}
                    >
                        <IconButton 
                            onClick={() => addRow(index)}
                        >
                            <PlaylistAddIcon />
                        </IconButton>
                    </Box>
                </Box>
            </Box>}
        </Grid>)}

        {rows.length === 0 && <Box
                sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "100%",
                }}
            >
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 60,
                        minHeight: 8,
                        position: "relative",
                        background: "rgba(0, 100, 100, 0.2)",
                        "button": {
                            opacity: 0,
                        },
                        ":hover button": {
                            opacity: 1,
                        }
                    }}
                >


                    <Box
                        sx={{
                            position: "absolute",
                            zIndex: 999,
                        }}
                    >
                        <IconButton 
                            onClick={() => addRow(0)}
                        >
                            <PlaylistAddIcon />
                        </IconButton>
                    </Box>
                </Box>
            </Box>}
    </Grid>
    </Box>
}

