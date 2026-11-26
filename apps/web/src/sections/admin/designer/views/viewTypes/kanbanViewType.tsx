import type { IViewTypeDesigner } from '../viewTypeDesigner';
import { getHid } from '../../../../../utils/helper';

/**
 * @file The kanban view type in the view designer. It has the texts of the kanban, the picture of
 * its tile, its action list and its references. The start shape with the two new fields is in
 * kanbanSeed.ts.
 * Keep this file free of editors and of the save store, see viewTypeDesigner.ts.
 */

function KanbanSchematic() {
    const columns = [10, 60, 110];
    const cards = [22, 44, 66];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            {columns.map((x) => (
                <g key={`col-${x}`}>
                    <rect x={x} y="10" width="40" height="84" rx="3" fill="currentColor" fillOpacity="0.06" />
                    <rect x={x + 4} y="14" width="28" height="3" rx="1" fill="currentColor" fillOpacity="0.55" />
                    {cards.map((y) => (
                        <rect
                            key={`card-${x}-${y}`}
                            x={x + 4}
                            y={y - 2}
                            width="32"
                            height="14"
                            rx="2"
                            fill="currentColor"
                            fillOpacity="0.18"
                        />
                    ))}
                </g>
            ))}
        </>
    );
}

function normalizeKanban(raw: unknown): unknown {
    const k = raw as Record<string, unknown>;
    const flatten = (v: unknown) => v === undefined || typeof v === 'string'
        ? v
        : getHid(v as Parameters<typeof getHid>[0]);
    const itemActions = Array.isArray(k.itemActions) ? k.itemActions.map((a) => typeof a === 'string'
        ? a
        : (a ? getHid(a as Parameters<typeof getHid>[0]) : a)) : k.itemActions;
    return {
        ...k,
        columns: flatten(k.columns),
        weight: flatten(k.weight),
        cardDisplay: flatten(k.cardDisplay),
        editForm: flatten(k.editForm),
        ...(itemActions !== undefined ? { itemActions } : {}),
    };
}

export const kanbanViewType: IViewTypeDesigner<'kanban'> = {
    label: 'Kanban',
    description: 'Cards grouped into columns. Drag to reorder; pick which enumeration field drives columns.',
    Schematic: KanbanSchematic,
    actionLists: [
        { key: 'itemActions', title: 'Item actions', subtitle: 'Per-card buttons shown on each kanban card.' },
    ],
    normalize: normalizeKanban,
    // Fields the kanban view binds to on the entity, the card display,
    // the edit form, item actions.
    references: [
        { path: 'columns', refType: 'field' },
        { path: 'weight', refType: 'field' },
        // The preview does not load the card display today, so it has no swapInPreview.
        { path: 'cardDisplay', refType: 'display' },
        { path: 'editForm', refType: 'form' },
        { path: 'itemActions[]', refType: 'menu', swapInPreview: true },
    ],
};
