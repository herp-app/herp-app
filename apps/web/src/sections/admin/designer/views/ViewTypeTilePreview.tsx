import { Box } from '@mui/material';

/**
 * @file Schematic SVG previews of the view types (table, kanban, card list, list and detail) for
 * the view type chooser tiles.
 */

/**
 * Schematic preview tiles for the viewType chooser. Pure SVG — no layout
 * editing, no live data — meant only to communicate the shape of each
 * variant at a glance.
 */
export type ViewTypeKind = 'table' | 'kanban' | 'cardList' | 'listDetail';

const SCHEMATICS: Record<ViewTypeKind, () => JSX.Element> = {
    table: TableSchematic,
    kanban: KanbanSchematic,
    cardList: CardListSchematic,
    listDetail: ListDetailSchematic,
};

export function ViewTypeTilePreview({ kind }: { kind: ViewTypeKind }) {
    const Schematic = SCHEMATICS[kind];
    return (
        <Box
            sx={{
                width: '100%',
                aspectRatio: '16 / 10',
                bgcolor: 'background.default',
                borderRadius: 1,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'stretch',
            }}
        >
            <svg viewBox="0 0 160 100" width="100%" height="100%" preserveAspectRatio="none">
                <Schematic />
            </svg>
        </Box>
    );
}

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
