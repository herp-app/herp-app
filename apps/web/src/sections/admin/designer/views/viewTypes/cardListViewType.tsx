import type { IViewTypeDesigner } from '../viewTypeDesigner';
import { getHid } from '../../../../../utils/helper';

/**
 * @file The card list view type in the view designer. It has the texts of the card list, the
 * picture of its tile, its action list and its references.
 * Keep this file free of editors and of the save store, see viewTypeDesigner.ts.
 */

function CardListSchematic() {
    // A flat grid of equal cards — 4 columns x 2 rows.
    const colXs = [8, 45, 82, 119];
    const rowYs = [12, 54];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            {rowYs.map((y) => colXs.map((x) => (
                <g key={`card-${x}-${y}`}>
                    <rect x={x} y={y} width="33" height="34" rx="3" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeOpacity="0.2" />
                    <rect x={x + 4} y={y + 5} width="20" height="3" rx="1" fill="currentColor" fillOpacity="0.55" />
                    <rect x={x + 4} y={y + 13} width="25" height="2.5" rx="1" fill="currentColor" fillOpacity="0.3" />
                    <rect x={x + 4} y={y + 19} width="25" height="2.5" rx="1" fill="currentColor" fillOpacity="0.3" />
                    <rect x={x + 4} y={y + 25} width="16" height="2.5" rx="1" fill="currentColor" fillOpacity="0.3" />
                </g>
            )))}
        </>
    );
}

function normalizeCardList(raw: unknown): unknown {
    const c = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v as Parameters<typeof getHid>[0]);
    const itemActions = Array.isArray(c.itemActions) ? c.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : c.itemActions;
    return {
        ...c,
        display: flatten(c.display),
        ...(itemActions !== undefined ? { itemActions } : {}),
    };
}

export const cardListViewType: IViewTypeDesigner<'cardList'> = {
    label: 'Card List',
    description: 'A flat, paginated grid of cards rendered by a Display. Configurable column count, filter, sort and pagination.',
    Schematic: CardListSchematic,
    actionLists: [
        { key: 'itemActions', title: 'Item actions', subtitle: 'Per-card buttons shown on each card.' },
    ],
    normalize: normalizeCardList,
    // The single Display rendered on every card, and optional per-card
    // item actions.
    references: [
        { path: 'display', refType: 'display', swapInPreview: true },
        { path: 'itemActions[]', refType: 'menu', swapInPreview: true },
    ],
};
