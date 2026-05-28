import type { IValues, IView, IViewProps, IViewTable } from "herp-types";
import type { ViewColumnComponent } from "./viewColumnComponents";
import { Checkbox, TableCell, TableRow } from "@mui/material";
import { DisplayProvider } from "../../displays/DisplayContext";
import FieldDisplay from "../../fields/FieldDisplay";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useAtomValue, useSetAtom } from "jotai";
import { viewConfigAtom, viewSelectedAtom, selectViewItemAtom } from "../ViewContext";
import ViewTableRowActions from "./ViewTableRowActions";
import { getReplaceOverride, getSyntheticColumns } from "./viewColumnComponents";

type Props = {
    view: IView;
    table: IViewTable;
    row: IValues;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;

export default function ViewTableRow(props: Props) {
    const {view, table, row,  onSelect, disableActions, columnComponents } = props;
    const configuration = useAtomValue(viewConfigAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const selectItem = useSetAtom(selectViewItemAtom);
    const {go} = useTabNavigate();
    const leadingColumns = getSyntheticColumns(columnComponents, table.columns, "start");
    const trailingColumns = getSyntheticColumns(columnComponents, table.columns, "end");

    const resolveEntityKey = (fieldName: string): string => {
        for (const [key, field] of Object.entries(configuration.entity.fields)) {
            if (field.name === fieldName) return key;
        }
        return fieldName;
    };

    const rowSelect = (id: string) => {
        selectItem(id);
    }

    const onClick = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>) => {
        if (onSelect) rowSelect(row._hid.toString());
        if (!onSelect && e.detail === 2 && table.rowActions) {
            const menu = table.rowActions[0];
            go(menu, row as { _hid: string });
        }
    }

    return <DisplayProvider 
                    schema={view.entity.fields} 
                    values={row}
                >

                    <TableRow
                        hover
                        tabIndex={-1}
                        onClick={onClick}
                    >
                        {typeof onSelect === "function" && <TableCell padding="checkbox"> 
                            <Checkbox
                                color="primary"
                                checked={selected.findIndex(item => item === row._hid.toString()) >= 0 ? true : false}
                                inputProps={{
                                    'aria-label': 'select entries',
                                }}
                            />
                        </TableCell>}
                        
                        {leadingColumns.map((col, i) => {
                            const Cell = col.component;
                            return <TableCell key={`lead-${col.id ?? i}`}>
                                <Cell row={row} value={undefined} />
                            </TableCell>;
                        })}

                        {table.columns.map((column) =>  {
                            const entityFieldKey = resolveEntityKey(column.field.name);
                            const value = row.hasOwnProperty(entityFieldKey) ? row[entityFieldKey] : undefined;
                            const override = getReplaceOverride(columnComponents, column);

                            return <TableCell
                                key={column.field._hid.toString()}
                            >
                                {override
                                    ? <override.component row={row} value={value} field={column.field} />
                                    : row.hasOwnProperty(entityFieldKey)
                                        ? <FieldDisplay
                                            value={value}
                                            field={column.field}
                                            display={{_hid: "", displayLabel: "disable", hideItemLabels: true}}
                                            widget={column.field.defaultDisplayWidget}
                                        />
                                        : ""
                                }
                            </TableCell>
                        })}

                        {trailingColumns.map((col, i) => {
                            const Cell = col.component;
                            return <TableCell key={`trail-${col.id ?? i}`}>
                                <Cell row={row} value={undefined} />
                            </TableCell>;
                        })}

                        {table.rowActions && table.rowActions.length > 0 && !disableActions && <TableCell>
                        <ViewTableRowActions
                                actions={table.rowActions}
                                item={row}
                        />
                        </TableCell>}

                    </TableRow>
                </DisplayProvider>
}