import { TablePagination, type TablePaginationButton } from "herp-ui";
import { useT } from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewQueryAtom, viewDataAtom, setViewQueryAtom } from "../ViewContext";
import styles from "./ViewTablePagination.module.css";

/**
 * @file Paging row of the table view on herp-ui's TablePagination: rows per page (25 … 500), the
 * range "1 - 25 of 128" and the buttons to the first, previous, next and last page.
 */

const BUTTON_LABELS: Record<TablePaginationButton, string> = {
    first: "First Page",
    previous: "Previous Page",
    next: "Next Page",
    last: "Last Page",
};

export default function ViewTablePagination () {
    const t = useT();
    const query = useAtomValue(viewQueryAtom);
    const data = useAtomValue(viewDataAtom);
    const setQuery = useSetAtom(setViewQueryAtom);

    const limit = query.limit ? query.limit : 999999;
    const skip = query.skip ? query.skip : 0;

    return <TablePagination
        className={styles.root}
        rowsPerPageOptions={[25, 50, 100, 250, 500]}
        count={data ? data.length : 0}
        rowsPerPage={limit}
        page={Math.round(skip / limit)}
        onPageChange={(_event, newPage) => setQuery({ skip: newPage * limit })}
        onRowsPerPageChange={(newLimit) => setQuery({ skip: 0, limit: newLimit })}
        showFirstButton
        showLastButton
        getItemAriaLabel={(type) => t(BUTTON_LABELS[type])}
        labelDisplayedRows={({ from, to, count }) => t("$from - $to of $count", {"$from": from, "$to": to, "$count": count})}
        labelRowsPerPage={t("Rows per page:")}
    />;
}
