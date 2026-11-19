import { Stack } from '@mui/material';
import { Text } from "herp-ui";
import { PALETTE_ITEMS, PaletteItem, paletteItemKey } from '../../layouts/LayoutDesignerSidebar';

/**
 * @file Slim variant of the layout palette: just the draggable item list.
 *
 * The legacy `LayoutDesignerPaletteSidebar` includes a header row with its
 * own undo/redo IconButtons. Use `LayoutPaletteItems` instead when the
 * unified `<DesignerHistoryButtons>` lives elsewhere in the layout, so the
 * user only sees one set of history controls.
 *
 * `allowPageAreas={false}` hides the page-area items for layouts that are never
 * a page (a document widget's embedded layout).
 */
export function LayoutPaletteItems({ allowPageAreas = true }: { allowPageAreas?: boolean } = {}) {
    const items = allowPageAreas ? PALETTE_ITEMS : PALETTE_ITEMS.filter((item) => item.type !== 'pageArea');
    return (
        <Stack spacing={0.5} sx={{ p: 1 }}>
            <Text variant="caption" color="muted">
                Drag layout elements onto the canvas.
            </Text>
            {items.map((item) => (
                <PaletteItem key={paletteItemKey(item)} item={item} />
            ))}
        </Stack>
    );
}
