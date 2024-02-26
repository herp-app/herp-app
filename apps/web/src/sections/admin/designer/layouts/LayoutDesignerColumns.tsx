import { Grid } from "@mui/material";
import { get } from "lodash";
import { ILayoutColumn } from "../../../../components/layout/ILayout"
import LayoutDesignerColumn from "./columns/LayoutDesignerColumn";
import { LayoutPath, useLayoutDesignerState } from "./LayoutDesignerContext";

type ColumnsProps = {
    path: LayoutPath;
}

export default function LayoutDesignerColumns(props: ColumnsProps) {
    const {path} = props;
    const {layout} = useLayoutDesignerState();
    const columns = get(layout, [...path, "columns"]) as Array<ILayoutColumn>;

    return <>
        <Grid 
            container 
            spacing={2}
            sx={{
                height: "calc(100% + 16px)",
            }}
        >
            {columns.map((col, index) => <LayoutDesignerColumn
                key={index}
                index={index}
                path={path}
                columnsLength={columns.length}
            />)}
        </Grid>
    </>
}



