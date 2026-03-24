import { Box, Typography } from '@mui/material';
import T from '../../../../../components/translation/Translation';
import { useFormDesignerState } from '../FormDesignerContext';
import { PALETTE_ITEMS, PaletteItem } from '../../layouts/LayoutDesignerSidebar';

export default function LayoutPanel({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    const { templateLayoutHid, activeSubLayout, subLayouts } = useFormDesignerState();

    // When editing a sub-layout, use its own template state instead of the main layout's
    const effectiveTemplateHid = activeSubLayout
        ? subLayouts[activeSubLayout]?.templateLayoutHid
        : templateLayoutHid;
    const isTemplateMode = !!effectiveTemplateHid;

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
