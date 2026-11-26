import type { ViewTypeKey } from 'herp-types';
import { Box } from '@mui/material';
import { VIEW_TYPE_DESIGNERS } from './viewTypeDesigner';

/**
 * @file The schematic SVG preview of a view type for the view type chooser tiles. The picture
 * of every view type comes from the view type registry (viewTypeDesigner.ts).
 */

/** The kind of a tile is the key of its view type. */
export type ViewTypeKind = ViewTypeKey;

/**
 * Schematic preview tiles for the viewType chooser. Pure SVG — no layout
 * editing, no live data — meant only to communicate the shape of each
 * variant at a glance.
 */
export function ViewTypeTilePreview({ kind }: { kind: ViewTypeKind }) {
    const Schematic = VIEW_TYPE_DESIGNERS[kind].Schematic;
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
