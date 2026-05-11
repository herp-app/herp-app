import { Stack, Typography } from '@mui/material';
import { PALETTE_ITEMS, PaletteItem } from '../../layouts/LayoutDesignerSidebar';

/**
 * Slim variant of the layout palette: just the draggable item list.
 *
 * The legacy `LayoutDesignerPaletteSidebar` includes a header row with its
 * own undo/redo IconButtons. Use `LayoutPaletteItems` instead when the
 * unified `<DesignerHistoryButtons>` lives elsewhere in the layout, so the
 * user only sees one set of history controls.
 */
export function LayoutPaletteItems() {
    return (
        <Stack spacing={0.5} sx={{ p: 1 }}>
            <Typography variant="caption" color="text.secondary">
                Drag layout elements onto the canvas.
            </Typography>
            {PALETTE_ITEMS.map((item) => (
                <PaletteItem key={item.type} item={item} />
            ))}
        </Stack>
    );
}
