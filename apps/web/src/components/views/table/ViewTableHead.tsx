import type { IEntity, IViewProps, IViewTable } from "herp-types";
import type { ViewColumnComponent } from "./viewColumnComponents";
import { TableHead, TableRow, TableSortLabel } from "@mui/material";
import TableCell, { tableCellClasses } from '@mui/material/TableCell';
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewQueryAtom, viewConfigAtom, setViewQueryAtom, viewDataAtom, setViewSelectionAtom } from "../ViewContext";
import { styled } from "@mui/material/styles"
import { getSyntheticColumns } from "./viewColumnComponents";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { getHid } from "../../../utils/helper";
import styles from "./ViewTableHead.module.css";

/**
 * @file Head of the table view: column headers with sorting and the page selection checkbox. Still
 * MUI Table (herp-ui has no table yet); the header cells are compact as on the board (one line,
 * 12px padding, body text at weight 500) through a CSS Module with tokens.
 */

const VisuallyHidden = styled("span")(({theme}) => ({
    border: 0,
    clip: 'rect(0 0 0 0)',
    height: 1,
    margin: -1,
    overflow: 'hidden',
    padding: 0,
    position: 'absolute',
    top: 20,
    width: 1,
}));

const StyledTableCell = styled(TableCell)(({ theme }) => ({
    [`&.${tableCellClasses.head}`]: theme.palette.mode === "light" ? {
        backgroundColor: theme.palette.background.paper,
    } : {
        backgroundColor: theme.palette.background.paper,
        color: theme.palette.common.white,
    },
    [`&.${tableCellClasses.body}`]: {
        fontSize: 14,
    },
}));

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

    const createSortHandler = (property: string, direction: string) => (event: React.MouseEvent<unknown>) => {
        setQuery({
            skip: 0,
            sort: {
                [property]: direction === "desc" ? -1 : 1,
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

    return <TableHead className={styles.head}>
    <TableRow>
        {selection.active && <StyledTableCell padding="checkbox">
            {selection.multiple && <SelectionControl
                checked={pageSelected}
                indeterminate={pageSelectedCount > 0 && !pageSelected}
                disabled={!pageSelected && selection.limitReached}
                onChange={togglePage}
                ariaLabel="select all on this page"
            />}
        </StyledTableCell>}

        {leadingColumns.map((col, i) => (
            <StyledTableCell key={`lead-${col.id ?? i}`} className={styles.cell}>
                {col.header ? <T>{col.header}</T> : null}
            </StyledTableCell>
        ))}

        {table.columns.map((column, index) =>  {
            // Defensive: the populate may leave `column.field` as a hid
            // string instead of a populated IField (e.g. a saved view
            // whose field reference can't be resolved). Skip rendering
            // rather than crash on `.name` / `._hid`.
            if (!column.field || typeof column.field !== 'object' || !column.field._hid) {
                return null;
            }
            const fieldName = getColumnNameEntity(column.field.name);
            const active = sort.hasOwnProperty(fieldName);
            const direction = sort.hasOwnProperty(fieldName) && sort[fieldName] === 1 ? 'desc' : 'asc';

            return <StyledTableCell key={getHid(column.field._hid)} className={styles.cell}>
                {disableSorting ? (
                    <T>{column.field.label}</T>
                ) : (
                    <TableSortLabel
                        active={active}
                        direction={direction}
                        onClick={createSortHandler(fieldName, direction)}
                    >
                        <T>{column.field.label}</T>
                        {active ? (
                            <VisuallyHidden>
                                {direction === 'desc' ? 'sorted descending' : 'sorted ascending'}
                            </VisuallyHidden>
                        ) : null}
                    </TableSortLabel>
                )}
            </StyledTableCell>
        })}

        {trailingColumns.map((col, i) => (
            <StyledTableCell key={`trail-${col.id ?? i}`} className={styles.cell}>
                {col.header ? <T>{col.header}</T> : null}
            </StyledTableCell>
        ))}

        {table.rowActions && table.rowActions.length > 0 && !disableActions && <StyledTableCell className={styles.cell}>
            <T>Actions</T>
        </StyledTableCell>}
    </TableRow>
</TableHead>
}