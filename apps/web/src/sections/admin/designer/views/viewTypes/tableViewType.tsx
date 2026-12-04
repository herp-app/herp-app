import type { IViewTypeDesigner } from '../viewTypeDesigner';
import { getHid } from '../../../../../utils/helper';

/**
 * @file The table view type in the view designer. It has the texts of the table, the picture of
 * its tile, its action list, its own display option and its references.
 * Keep this file free of editors and of the save store, see viewTypeDesigner.ts.
 */

function TableSchematic() {
    const headerY = 12;
    const rowHeight = 12;
    const rows = [30, 44, 58, 72];
    const colXs = [8, 50, 92, 134];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            <rect x="4" y="4" width="152" height={headerY + 4} fill="currentColor" fillOpacity="0.08" />
            {colXs.map((x) => (
                <rect key={`h-${x}`} x={x} y={headerY - 4} width="30" height="4" rx="1" fill="currentColor" fillOpacity="0.55" />
            ))}
            {rows.map((y) => (
                <g key={`r-${y}`}>
                    <line x1="4" y1={y - rowHeight / 2 - 0.5} x2="156" y2={y - rowHeight / 2 - 0.5} stroke="currentColor" strokeOpacity="0.1" />
                    {colXs.map((x, i) => (
                        <rect
                            key={`c-${y}-${x}`}
                            x={x}
                            y={y - 2}
                            width={i === 0 ? 26 : 22}
                            height="3"
                            rx="1"
                            fill="currentColor"
                            fillOpacity="0.35"
                        />
                    ))}
                </g>
            ))}
        </>
    );
}

function normalizeTable(raw: unknown): unknown {
    const t = raw as { columns?: unknown[]; rowActions?: unknown[] } & Record<string, unknown>;
    const columns = Array.isArray(t.columns) ? t.columns.map((c) => {
        const col = c as { field?: unknown } & Record<string, unknown>;
        const field = col.field === undefined || typeof col.field === 'string'
            ? col.field
            : getHid(col.field as Parameters<typeof getHid>[0]);
        return { ...col, ...(field !== undefined ? { field } : {}) };
    }) : t.columns;
    const rowActions = Array.isArray(t.rowActions) ? t.rowActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : t.rowActions;
    return { ...t, ...(columns !== undefined ? { columns } : {}), ...(rowActions !== undefined ? { rowActions } : {}) };
}

export const tableViewType: IViewTypeDesigner<'table'> = {
    label: 'Table',
    description: 'Rows + columns. Sortable headers, optional pagination, optional filter bar.',
    Schematic: TableSchematic,
    actionLists: [
        { key: 'rowActions', title: 'Row actions', subtitle: 'Per-row buttons shown beside each table row.' },
    ],
    // A header row only exists in tables.
    settingSwitches: [{ key: 'hideHeader', label: 'Header' }],
    normalize: normalizeTable,
    references: [
        // Each column references a Field.
        { path: 'columns[].field', refType: 'field' },
        // Per-column display-widget override. A freshly-picked widget
        // rides as a tempHid until its displayWidget create resolves —
        // register the path so the rewrite walker swaps it for the real
        // hid, and flatten so a loaded populated widget object collapses
        // to its hid at the wire boundary (same reasoning as the column
        // field above).
        { path: 'columns[].widget', refType: 'displayWidget' },
        // Per-row actions reference menus.
        { path: 'rowActions[]', refType: 'menu', swapInPreview: true },
    ],
};
