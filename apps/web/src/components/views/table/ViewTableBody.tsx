import type { IView, IViewProps, IViewTable } from "herp-types";
import type { ViewColumnComponent } from "./viewColumnComponents";
import { Box, TableBody, TableCell, TableRow } from "@mui/material";
import { Skeleton } from '@mui/material';
import T from "../../translation/Translation";
import { useAtomValue } from "jotai";
import { viewDataAtom, viewQueryAtom, viewDataFetchingAtom } from "../ViewContext";
import ViewTableRow from "./ViewTableRow";
import { countSyntheticColumns } from "./viewColumnComponents";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { getHid } from "../../../utils/helper";

/**
 * @file Body of the table view: one row per item.
 */

type Props = {
    table: IViewTable;
    view: IView;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;

export default function ViewTableBody(props: Props) {
    const {table, columnComponents } = props;
    const data = useAtomValue(viewDataAtom);
    const query = useAtomValue(viewQueryAtom);
    const dataFetching = useAtomValue(viewDataFetchingAtom);
    const selectionColumns = useViewSelection().active ? 1 : 0;
    const syntheticCount = countSyntheticColumns(columnComponents, table.columns) + selectionColumns;

    return (
        <TableBody>
            {dataFetching && Array.from(Array(query.limit).keys()).map(item => <TableRow key={item}>
                {Array.from(Array(table.columns.length + syntheticCount).keys()).map(cellIndex =>  <TableCell key={"skeleton" + cellIndex} >
                    <Skeleton variant="rectangular" width="100%" height={10}/>
                </TableCell>)}

                {table.rowActions && table.rowActions.length > 0 && <TableCell>
                    <Skeleton variant="rectangular" width="100%" height={10}/>
                </TableCell>}
            </TableRow>
            )}

            {!dataFetching && data && data.data.length === 0 && <TableRow>
                <TableCell colSpan={(table.columns.length) + syntheticCount + Number((table?.rowActions && table?.rowActions.length > 0) ? 1 : 0)}>
                    <Box padding={4} style={{textAlign: "center"}}>
                        <T>No entries available</T>
                    </Box>
                </TableCell>
            </TableRow>}

            {!dataFetching  && data && data.data.map(row => {
                return <ViewTableRow
                    {...props}
                    row={row}
                    key={getHid(row._hid)}
                />
            })}
        </TableBody>
    );
}