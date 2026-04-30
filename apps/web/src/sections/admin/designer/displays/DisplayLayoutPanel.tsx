import { Box, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import { useElementPlacerState } from '../element-placer';
import { PALETTE_ITEMS, PaletteItem } from '../layouts/LayoutDesignerSidebar';

/** Layout-tab content for the Display designer's left sidebar.
 *  - Template mode: shows a hint that the layout is locked + a link to switch to custom.
 *  - Custom mode: shows the layout palette (slots, regions, tabs, collapse, ...) so the user
 *    can drag them onto the canvas. Mirrors Forms' `LayoutPanel`. */
export default function DisplayLayoutPanel({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    const { templateLayoutHid } = useElementPlacerState();
    const isTemplateMode = !!templateLayoutHid;

    if (isTemplateMode) {
        return (
            <Box sx={{ p: 1 }}>
                <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>You are using a layout template. To create a custom layout change Layout Type</T>{' '}
                    <Box
                        component="span"
                        onClick={onOpenLayoutChooser}
                        sx={{ color: 'error.main', cursor: 'pointer', textDecoration: 'underline' }}
                    >
                        <T>here</T>
                    </Box>
                </Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Drag to add</T>
            </Typography>
            {PALETTE_ITEMS.map((item) => (
                <PaletteItem key={item.regionLayout ? `${item.type}-${item.regionLayout}` : item.type} item={item} />
            ))}
        </Box>
    );
}
