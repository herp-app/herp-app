import { Box } from '@mui/material';

/**
 * Schematic preview tiles for the viewType chooser. Pure SVG — no layout
 * editing, no live data — meant only to communicate the shape of each
 * variant at a glance.
 */
export type ViewTypeKind = 'table' | 'kanban';

export function ViewTypeTilePreview({ kind }: { kind: ViewTypeKind }) {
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
                {kind === 'table' ? <TableSchematic /> : <KanbanSchematic />}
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
