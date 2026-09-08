import type { IView, IViewProps } from 'herp-types';
import type { ViewColumnComponent } from "./viewColumnComponents";
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import ViewTableBody from "./ViewTableBody";
import ViewTablePagination from "./ViewTablePagination";
import ViewTableHead from "./ViewTableHead";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import { Box } from "@mui/system";
import { DataViewContext } from "../../fields/displayWidgets/FieldDisplayLabel";

type Props = {
    view: IView;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;


export default function ViewTable(props: Props) {
    const {view, disableActions} = props;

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

    // The selection toggle lives in the filter bar's addon slot; it needs
    // the bar mounted even when the filter itself is disabled.
    const filterAddons = !disableActions && !settings.disableBulkOperations ? <ViewSelectionToggle /> : null;
    const showFilterBar = showFilter || !!filterAddons;

    return <Box
        sx={{
            display: "flex",
            flexDirection: "column",
            height: "100%",
        }}
    >
        <ViewSelectionBar />
        {showFilterBar && <ViewFilter
            filterSchema={view.filterSchema!}
            disableFilter={!showFilter}
            filterAddons={filterAddons}
        />}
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
