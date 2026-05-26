import type { IValues, IView, IViewProps, IViewTable } from "herp-types";
import { Checkbox, TableCell, TableRow } from "@mui/material";
import { DisplayProvider } from "../../displays/DisplayContext";
import FieldDisplay from "../../fields/FieldDisplay";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useAtomValue, useSetAtom } from "jotai";
import { viewConfigAtom, viewSelectedAtom, selectViewItemAtom } from "../ViewContext";
import ViewTableRowActions from "./ViewTableRowActions";

type Props = {
    view: IView;
    table: IViewTable;
    row: IValues;
} & IViewProps;

export default function ViewTableRow(props: Props) {
    const {view, table, row,  onSelect, disableActions } = props;
    const configuration = useAtomValue(viewConfigAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const selectItem = useSetAtom(selectViewItemAtom);
    const {go} = useTabNavigate();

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
                        
                        {table.columns.map((column) =>  {
                            let entityFieldKey: string = column.field.name;
                            for (const [key, field] of Object.entries(configuration.entity.fields)) {
                                if (field.name === column.field.name) {
                                    entityFieldKey = key;
                                }
                            }

                            return <TableCell 
                                key={column.field._hid.toString()}
                            >
                                {row.hasOwnProperty(entityFieldKey) 
                                    ? <FieldDisplay 
                                        value={row[entityFieldKey]}
                                        field={column.field}
                                        display={{_hid: "", displayLabel: "disable", hideItemLabels: true}}
                                        widget={column.field.defaultDisplayWidget}
                                    /> 
                                    : ""
                                }
                            </TableCell>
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