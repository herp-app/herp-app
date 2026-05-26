import type { IView, IViewProps, IViewTable } from "herp-types";
import { Box, TableBody, TableCell, TableRow } from "@mui/material";
import { Skeleton } from '@mui/material';
import T from "../../translation/Translation";
import { useAtomValue } from "jotai";
import { viewDataAtom, viewQueryAtom, viewDataFetchingAtom } from "../ViewContext";
import ViewTableRow from "./ViewTableRow";

type Props = {
    table: IViewTable;
    view: IView;
} & IViewProps;

export default function ViewTableBody(props: Props) {
    const {table } = props;
    const data = useAtomValue(viewDataAtom);
    const query = useAtomValue(viewQueryAtom);
    const dataFetching = useAtomValue(viewDataFetchingAtom);

    return (
        <TableBody>
            {dataFetching && Array.from(Array(query.limit).keys()).map(item => <TableRow key={item}>
                {table.columns.map((column) =>  <TableCell key={"skeleton" + column.field.name} >
                    <Skeleton variant="rectangular" width="100%" height={10}/>
                </TableCell>)}

                {table.rowActions && table.rowActions.length > 0 && <TableCell> 
                    <Skeleton variant="rectangular" width="100%" height={10}/>
                </TableCell>}
            </TableRow>
            )}

            {!dataFetching && data && data.data.length === 0 && <TableRow>
                <TableCell colSpan={(table.columns.length) + Number((table?.rowActions && table?.rowActions.length > 0) ? 1 : 0)}>
                    <Box padding={4} style={{textAlign: "center"}}>
                        <T>No entries available</T>
                    </Box>
                </TableCell>
            </TableRow>}

            {!dataFetching  && data && data.data.map(row => {
                return <ViewTableRow
                    {...props}
                    row={row}
                    key={row._hid.toString()}
                />
            })}
        </TableBody>
    );
}