import type { IView, IViewProps } from 'herp-types';
import type { ViewColumnComponent } from "./viewColumnComponents";
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import ViewTableBody from "./ViewTableBody";
import ViewTablePagination from "./ViewTablePagination";
import ViewTableHead from "./ViewTableHead";
import ViewFilter from "../viewFilter/ViewFilter";
import { Box } from "@mui/system";
import { DataViewContext } from "../../fields/displayWidgets/FieldDisplayLabel";

type Props = {
    view: IView;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;


export default function ViewTable(props: Props) {
    const {view} = props;

    if (!view.viewType?.table) {
        return <>Error: This view is not a table</>
    }

    // Block-level settings (`disableFilter` / `disableSorting` /
    // `disablePagination`) are optional; absent reads as "feature
    // enabled" so existing ymls keep their current behaviour.
    const settings = view.viewType.table.settings ?? {};
    const showFilter = !!view.filterSchema && !settings.disableFilter;
    const showPagination = !settings.disablePagination;
    const showHeader = !settings.hideHeader;

    return <Box
        sx={{
            display: "flex",
            flexDirection: "column",
            height: "100%",
        }}
    >
        {showFilter && <ViewFilter filterSchema={view.filterSchema!} />}
        <TableContainer sx={{flexGrow: 1}}>
            <Table stickyHeader aria-label="simple table">
                {showHeader && <ViewTableHead table={view.viewType.table} {...props} />}
                {/* Data view: column headers carry the labels, so force cell
                    labels off (overrides any per-widget displayLabel). The box
                    framing stays governed by the view's defaultFieldDesign. */}
                <DataViewContext.Provider value={true}>
                    <ViewTableBody table={view.viewType.table} {...props} />
                </DataViewContext.Provider>
            </Table>
        </TableContainer>
        {showPagination && <Box>
            <ViewTablePagination />
        </Box>}
    </Box>
}
