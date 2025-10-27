import type { IView, IViewProps } from 'herp-types';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import ViewTableBody from "./ViewTableBody";
import ViewTablePagination from "./ViewTablePagination";
import ViewTableHead from "./ViewTableHead";
import ViewTableFilter from "./ViewTableFilter";
import { Box } from "@mui/system";

type Props = {
    view: IView;
} & IViewProps;


export default function ViewTable(props: Props) {
    const {view} = props;

    if (!view.viewType.table) {
        return <>Error: This view is not a table</>
    }

    return <Box
        sx={{
            display: "flex",
            flexDirection: "column",
            height: "100%",
        }}
    >
        {view.filterSchema && <ViewTableFilter filterSchema={view.filterSchema} />}
        <TableContainer sx={{flexGrow: 1}}>
            <Table stickyHeader sx={{minWidth: 650}} aria-label="simple table">
                <ViewTableHead table={view.viewType.table} {...props} />
                <ViewTableBody table={view.viewType.table} {...props} />
            </Table>
        </TableContainer>
        <Box>
            <ViewTablePagination />
        </Box>
    </Box>
}
