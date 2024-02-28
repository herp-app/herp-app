import { Checkbox, TableCell, TableRow } from "@mui/material";
import { useDataContextSet } from "../../../app/dataContext/DataContext";
import { IValues } from "../../../app/IApp";
import { DisplayProvider } from "../../displays/DisplayContext";
import FieldDisplay from "../../fields/FieldDisplay";
import useMenuNavigate from "../../menus/useMenuNavigate";
import { IView, IViewProps, IViewTable } from "../IView";
import { useViewDispatch, useViewState } from "../ViewContext";
import ViewTableRowActions from "./ViewTableRowActions";

type Props = {
    view: IView;
    table: IViewTable;
    row: IValues;
} & IViewProps;

export default function ViewTableRow(props: Props) {
    const {view, table, row,  onSelect, disableActions } = props;
    const {configuration, selected} = useViewState();
    const dispatchViewState = useViewDispatch();
    const [, setContentId] = useDataContextSet<{contentId: string}>("contentId");
    const {go} = useMenuNavigate();

    const rowSelect = (id: string) => {
        dispatchViewState({
            type: "SELECT",
            id
        });
    }

    const onClick = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>) => {
        if (onSelect) rowSelect(row._hid.toString()); 
        if (!onSelect && e.detail === 2 && table.rowActions) {
            const menu = table.rowActions[0];
            if (menu.action.link) {
                go(menu);
            }
            if (menu.action.edit) {
                setContentId({contentId: row._hid.toString()});
                go(menu);
            }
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
                                        display={{_hid: "", hideLabel: true, hideItemLabels: true}}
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