import type { IViewTypeDesigner } from '../viewTypeDesigner';
import { getHid } from '../../../../../utils/helper';

/**
 * @file The list and detail view type in the view designer. It has the texts of the type, the
 * picture of its tile, its action list and its references.
 * Keep this file free of editors and of the save store, see viewTypeDesigner.ts.
 */

function ListDetailSchematic() {
    // A narrow one-column list on the left (the second item selected), the
    // wider pane with the opened record on the right.
    const itemYs = [10, 30, 50, 70];
    const selectedY = 30;
    const detailLines = [
        { y: 30, width: 52 },
        { y: 38, width: 72 },
        { y: 46, width: 64 },
        { y: 58, width: 72 },
        { y: 66, width: 44 },
    ];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            {itemYs.map((y) => (
                <g key={`item-${y}`}>
                    <rect
                        x="8"
                        y={y}
                        width="44"
                        height="16"
                        rx="2"
                        fill="currentColor"
                        fillOpacity={y === selectedY ? 0.22 : 0.1}
                        stroke="currentColor"
                        strokeOpacity={y === selectedY ? 0.45 : 0.15}
                    />
                    <rect x="12" y={y + 4} width="26" height="3" rx="1" fill="currentColor" fillOpacity="0.55" />
                    <rect x="12" y={y + 10} width="34" height="2.5" rx="1" fill="currentColor" fillOpacity="0.3" />
                </g>
            ))}
            <rect x="58" y="10" width="94" height="80" rx="3" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.2" />
            <rect x="64" y="16" width="40" height="4" rx="1" fill="currentColor" fillOpacity="0.55" />
            {detailLines.map((line) => (
                <rect key={`line-${line.y}`} x="64" y={line.y} width={line.width} height="3" rx="1" fill="currentColor" fillOpacity="0.3" />
            ))}
        </>
    );
}

function normalizeListDetail(raw: unknown): unknown {
    const l = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v);
    const itemActions = Array.isArray(l.itemActions) ? l.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a) : a)) : l.itemActions;
    // `detailAction` is optional: only carried when set (or explicitly cleared
    // to ''), so a view without one keeps the clean persisted shape.
    return {
        ...l,
        display: flatten(l.display),
        ...(l.detailAction !== undefined ? { detailAction: flatten(l.detailAction) } : {}),
        ...(itemActions !== undefined ? { itemActions } : {}),
    };
}

export const listDetailViewType: IViewTypeDesigner<'listDetail'> = {
    label: 'List and detail',
    description: 'A list beside the record it opens. Each item is drawn by a Display; a click shows the record in the pane next to the list.',
    Schematic: ListDetailSchematic,
    actionLists: [
        { key: 'itemActions', title: 'Item actions', subtitle: 'Per-item buttons shown on each list item.' },
    ],
    normalize: normalizeListDetail,
    // The Display every list item is drawn with, the menu that opens the
    // selected record in the pane, and optional per-item actions.
    references: [
        { path: 'display', refType: 'display', swapInPreview: true },
        { path: 'detailAction', refType: 'menu', swapInPreview: true },
        { path: 'itemActions[]', refType: 'menu', swapInPreview: true },
    ],
};
