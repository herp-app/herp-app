import type { IEntity, IViewProps, IViewTable } from "herp-types";
import { sortPathForField } from "herp-types";
import type { ViewColumnComponent } from "./viewColumnComponents";
import { TableCell, TableHead, TableRow, TableSortLabel } from "herp-ui";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewQueryAtom, viewConfigAtom, setViewQueryAtom, viewDataAtom, setViewSelectionAtom } from "../ViewContext";
import { getSyntheticColumns } from "./viewColumnComponents";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { getHid } from "../../../utils/helper";
import styles from "./ViewTableHead.module.css";

/**
 * @file Head of the table view: column headers with sorting and the page selection checkbox, on
 * herp-ui's TableHead (paper ground, head rule, bodyStrong, one line). A sorted column shows its
 * current direction and announces it (`aria-sort`); a click sorts ascending, or flips an ascending
 * sort. A column of a composite field with a sort part sorts by that part (a date range by its
 * start, a measure by its base amount). The actions column's title is for screen readers only (designer's table board).
 */

type Props = {
    table: IViewTable;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;

export default function ViewTableHead (props: Props) {
    const {table, disableActions, columnComponents} = props;
    const leadingColumns = getSyntheticColumns(columnComponents, table.columns, "start");
    const trailingColumns = getSyntheticColumns(columnComponents, table.columns, "end");
    const query = useAtomValue(viewQueryAtom);
    const configuration = useAtomValue(viewConfigAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    const data = useAtomValue(viewDataAtom);
    const selection = useViewSelection();
    const setSelection = useSetAtom(setViewSelectionAtom);

    // Header control of a multi selection: selects / deselects the current page.
    const pageHids = (data?.data ?? []).map(item => getHid(item._hid));
    const pageSelectedCount = pageHids.filter(hid => selection.selected.includes(hid)).length;
    const pageSelected = pageHids.length > 0 && pageSelectedCount === pageHids.length;
    const togglePage = () => {
        if (pageSelected) {
            setSelection(selection.selected.filter(hid => !pageHids.includes(hid)));
        } else {
            setSelection([...selection.selected, ...pageHids]);
        }
    };
    const sort = query.sort ? query.sort : {};
    // Block-level disable kills sorting for ALL columns (per-column
    // `sortable` flag still applies on top once that's wired).
    const disableSorting = !!table.settings?.disableSorting;

    // An ascending column flips to descending; any other click sorts ascending.
    const sortBy = (property: string, current: "asc" | "desc" | undefined) => {
        setQuery({
            skip: 0,
            sort: {
                [property]: current === "asc" ? -1 : 1,
            }
        })
    };

    const getColumnNameEntity = (name: string): string => {
        const entity: IEntity = configuration.entity;
        const entries = Object.entries(entity.fields);
        const out = entries.find(([, field]) => field.name === name);
        if (out) {
            return out[0];
        }
        return name;
    }

    return <TableHead>
    <TableRow>
        {selection.active && <TableCell padding="checkbox">
            {selection.multiple && <SelectionControl
                checked={pageSelected}
                indeterminate={pageSelectedCount > 0 && !pageSelected}
                disabled={!pageSelected && selection.limitReached}
                onChange={togglePage}
                ariaLabel="select all on this page"
            />}
        </TableCell>}

        {leadingColumns.map((col, i) => (
            <TableCell key={`lead-${col.id ?? i}`}>
                {col.header ? <T>{col.header}</T> : null}
            </TableCell>
        ))}

        {table.columns.map((column) =>  {
            // Defensive: the populate may leave `column.field` as a hid
            // string instead of a populated IField (e.g. a saved view
            // whose field reference can't be resolved). Skip rendering
            // rather than crash on `.name` / `._hid`.
            if (!column.field || typeof column.field !== 'object' || !column.field._hid) {
                return null;
            }
            // A composite with a sort part sorts by that part, e.g. "range.start" or "weight.baseAmount".
            const sortPath = sortPathForField(getColumnNameEntity(column.field.name), column.field.fieldType);
            const current = sort.hasOwnProperty(sortPath) ? (sort[sortPath] === 1 ? "asc" : "desc") : undefined;

            return <TableCell key={getHid(column.field._hid)} sortDirection={disableSorting ? false : current ?? false}>
                {disableSorting ? (
                    <T>{column.field.label}</T>
                ) : (
                    <TableSortLabel
                        active={current !== undefined}
                        direction={current ?? "asc"}
                        onClick={() => sortBy(sortPath, current)}
                    >
                        <T>{column.field.label}</T>
                    </TableSortLabel>
                )}
            </TableCell>
        })}

        {trailingColumns.map((col, i) => (
            <TableCell key={`trail-${col.id ?? i}`}>
                {col.header ? <T>{col.header}</T> : null}
            </TableCell>
        ))}

        {table.rowActions && table.rowActions.length > 0 && !disableActions && <TableCell>
            <span className={styles.visuallyHidden}><T>Actions</T></span>
        </TableCell>}
    </TableRow>
</TableHead>
}
