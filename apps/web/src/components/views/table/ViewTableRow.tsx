import type { IFieldWidget, ISchema, IValues, IView, IViewProps, IViewTable } from "herp-types";
import type { ReactNode } from "react";
import type { ViewColumnComponent } from "./viewColumnComponents";
import { TableCell, TableRow } from "herp-ui";
import React, { useEffect, useMemo, useState } from "react";
import { DataContextProvider, useDataContextSet } from "../../../app/dataContext/DataContext";
import { hasPillAffix } from "../../fields/useFieldAffixes";
import { DisplayProvider } from "../../displays/DisplayContext";
import FieldDisplay from "../../fields/FieldDisplay";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { canOpenInNewTab, isNewTabClick, preventMiddleScroll } from "../../../app/tabs/newTabClick";
import { useAtomValue } from "jotai";
import { viewConfigAtom } from "../ViewContext";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import { EntryContextMenu } from "../entryActions";
import { getReplaceOverride, getSyntheticColumns } from "./viewColumnComponents";
import { useResolvedWidget } from "../../../sections/admin/designer/_shared/field/useResolved";
import { getHid } from "../../../utils/helper";
import { isOwnEntryClick } from "../entryClick";
import styles from "./ViewTableRow.module.css";

/**
 * @file Row of the table view on herp-ui's TableRow (hover tint, the selected tint in selection mode):
 * one cell per column, rendered through the column's display widget. A click opens the first row
 * action in the tab (designer, 2026-11-17; a Cmd/Ctrl-click or a middle click in a new tab), but not
 * a click on a control in a cell or one that ends a text selection; the row actions sit in the ⋮
 * menu at the row's end (`ViewKanbanItemActions`); a right-click on the row opens the same actions
 * (`EntryContextMenu`).
 * When a column's prefix or suffix holds a context pill, the data cells of the row get a
 * data-context scope of their own with the row as `contentValues`, like a record display. So the
 * pill reads the row's record (e.g. the code of the article it references), not the record of the
 * scope around the view. The row actions keep the scope around the view.
 */

type Column = IViewTable["columns"][number];

/**
 * A single data cell. Resolves the column's display widget through
 * useResolvedWidget so a per-column widget chosen/configured in the View
 * Designer updates the live preview immediately (the designer change-set
 * overlay). At runtime the column.widget is already a populated object —
 * passed as `loaded`, returned as-is, no fetch. Falls back to the field's
 * default display widget when the column has no override.
 */
function ViewTableCell(props: {
    row: IValues;
    column: Column;
    value: unknown;
    hasValue: boolean;
    override?: ViewColumnComponent;
}) {
    const { row, column, value, hasValue, override } = props;
    const columnWidget = (column as { widget?: unknown }).widget;
    const columnWidgetHid = typeof columnWidget === "string"
        ? columnWidget
        : (columnWidget && typeof columnWidget === "object" && "_hid" in columnWidget)
            ? String((columnWidget as { _hid: unknown })._hid)
            : "";
    const loadedColumnWidget = (columnWidget && typeof columnWidget === "object")
        ? columnWidget as IFieldWidget
        : undefined;
    const resolvedColumnWidget = useResolvedWidget(columnWidgetHid, "display", loadedColumnWidget);
    // When the column has an override, hand it to FieldDisplay as the
    // resolved object if we have it, else the raw value (object or bare
    // hid). FieldDisplay resolves a hid string itself (designer overlay
    // or /fieldWidgets fetch), so the override applies even when the view
    // populate didn't inline it. Only fall back to the field default when
    // the column carries no override at all.
    const widget = columnWidgetHid
        ? (resolvedColumnWidget ?? (columnWidget as IFieldWidget | string))
        : column.field.defaultDisplayWidget;

    return <TableCell>
        {override
            ? <override.component row={row} value={value} field={column.field} />
            // An unset boolean is semantically `false`, so always render the
            // boolean widget (showing the false indicator) instead of an empty
            // cell. Other field types keep an empty cell when the value is unset.
            : (hasValue || column.field.fieldType === "boolean")
                ? <FieldDisplay
                    value={value}
                    field={column.field}
                    // Data view: labels off, the column header carries them.
                    display={{_hid: "", displayLabel: "disable", hideItemLabels: true}}
                    // FieldDisplay accepts an embedded widget object OR a bare
                    // hid string at runtime (it resolves/fetches either); the
                    // prop type only models the object, hence the cast.
                    widget={widget as IFieldWidget | undefined}
                />
                : ""
        }
    </TableCell>;
}

/**
 * A data-context scope with `row` as `contentValues`. The row is there from the first render
 * (initial data) and is set again when it changes (a live update, a refetch).
 */
function RowRecordScope({ row, schema, children }: { row: IValues; schema: ISchema; children: ReactNode }) {
    // The row of the first render seeds the scope, RowRecordPublisher sets every later one.
    const [initialData] = useState(() => ({ contentValues: { values: row, schema } }));
    return <DataContextProvider contextName="tableRow" initialData={initialData}>
        <RowRecordPublisher row={row} schema={schema} />
        {children}
    </DataContextProvider>;
}

/** Sets the changed row into the row's scope. The scope goes away with the row, so no clear. */
function RowRecordPublisher({ row, schema }: { row: IValues; schema: ISchema }) {
    const [setContext] = useDataContextSet("contentValues");
    useEffect(() => {
        setContext(row, schema);
    }, [row, schema, setContext]);
    return null;
}

type Props = {
    view: IView;
    table: IViewTable;
    row: IValues;
    columnComponents?: ViewColumnComponent[];
} & IViewProps;

function ViewTableRow(props: Props) {
    const {view, table, row, disableActions, columnComponents } = props;
    const configuration = useAtomValue(viewConfigAtom);
    const selection = useViewSelection();
    const {go, openInNewTab} = useTabNavigate();
    const hid = getHid(row._hid);
    const isSelected = selection.isSelected(hid);
    const leadingColumns = getSyntheticColumns(columnComponents, table.columns, "start");
    const trailingColumns = getSyntheticColumns(columnComponents, table.columns, "end");

    // Field name → entity key, built once per entity instead of a scan of
    // every entity field for every cell of every row.
    const entityKeyByName = useMemo(() => {
        const map = new Map<string, string>();
        for (const [key, field] of Object.entries(configuration.entity.fields)) {
            map.set(field.name, key);
        }
        return map;
    }, [configuration.entity.fields]);
    const resolveEntityKey = (fieldName: string): string => entityKeyByName.get(fieldName) ?? fieldName;
    // Only a column with a pill in its prefix or suffix needs the row as its record scope.
    const needsRecordScope = useMemo(() => table.columns.some((column) => hasPillAffix(column.field)), [table.columns]);

    // Selection mode: a row click toggles the entry (the control does too), a
    // double-click selects and applies it (picker). Otherwise a click runs the
    // first row action; a Cmd/Ctrl-click or a middle click opens it in a new tab.
    const firstAction = table.rowActions?.[0];
    const openInNewTabOnClick = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>): boolean => {
        if (!firstAction || selection.active || !isNewTabClick(e) || !canOpenInNewTab(firstAction)) return false;
        e.preventDefault();
        openInNewTab(firstAction, { item: row as { _hid: string } });
        return true;
    };
    // Clicks from a control in a cell, from a dialog a cell renders, or that end a text selection
    // (copying) are not the row's.
    const onClick = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>) => {
        if (!isOwnEntryClick(e)) {
            return;
        }
        if (selection.onEntryClick(hid, e.detail)) {
            return;
        }
        if (e.detail === 1 && openInNewTabOnClick(e)) {
            return;
        }
        // A click on the row opens it with the first row action (designer, 2026-11-17).
        if (e.detail === 1 && firstAction && !isNewTabClick(e)) {
            go(firstAction, row as { _hid: string });
        }
    }
    const onAuxClick = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>) => {
        if (isOwnEntryClick(e)) openInNewTabOnClick(e);
    }
    const onMouseDown = (e: React.MouseEvent<HTMLTableRowElement, MouseEvent>) => {
        preventMiddleScroll(e, !selection.active && canOpenInNewTab(firstAction));
    }

    // The data cells. With a pill in a prefix or suffix they sit in the row's own record scope; the
    // row actions keep the scope around the view.
    const cells = table.columns.map((column) => {
        const entityFieldKey = resolveEntityKey(column.field.name);
        const hasValue = row.hasOwnProperty(entityFieldKey);
        const value = hasValue ? row[entityFieldKey] : undefined;
        const override = getReplaceOverride(columnComponents, column);

        return <ViewTableCell
            key={getHid(column.field._hid)}
            row={row}
            column={column}
            value={value}
            hasValue={hasValue}
            override={override}
        />;
    });

    return <DisplayProvider 
                    schema={view.entity.fields} 
                    values={row}
                >

                    <EntryContextMenu actions={table.rowActions} item={row} disabled={disableActions}>
                    <TableRow
                        hover
                        className={firstAction && !selection.active ? `${styles.row} ${styles.opens}` : styles.row}
                        selected={selection.active && isSelected}
                        tabIndex={-1}
                        onClick={onClick}
                        onAuxClick={onAuxClick}
                        onMouseDown={onMouseDown}
                    >
                        {selection.active && <TableCell padding="checkbox">
                            <SelectionControl
                                checked={isSelected}
                                single={selection.single}
                                disabled={!isSelected && selection.limitReached}
                                onChange={() => selection.toggle(hid)}
                            />
                        </TableCell>}
                        
                        {leadingColumns.map((col, i) => {
                            const Cell = col.component;
                            return <TableCell key={`lead-${col.id ?? i}`}>
                                <Cell row={row} value={undefined} />
                            </TableCell>;
                        })}

                        {needsRecordScope
                            ? <RowRecordScope row={row} schema={view.entity.fields}>{cells}</RowRecordScope>
                            : cells}

                        {trailingColumns.map((col, i) => {
                            const Cell = col.component;
                            return <TableCell key={`trail-${col.id ?? i}`}>
                                <Cell row={row} value={undefined} />
                            </TableCell>;
                        })}

                        {table.rowActions && table.rowActions.length > 0 && !disableActions && <TableCell size="small" align="right">
                        <ViewKanbanItemActions
                                actions={table.rowActions}
                                item={row}
                        />
                        </TableCell>}

                    </TableRow>
                    </EntryContextMenu>
                </DisplayProvider>;
}

// A row re-renders only when its own props change, not on every render of the body.
export default React.memo(ViewTableRow);
