import type { FieldDesignMode } from 'herp-types';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import T, { useT } from '../../../../../components/translation/Translation';
import { useElementPlacerStateOptional } from './ElementPlacer';
import type { PlacedField } from './placedField';

/**
 * Per-placement field-design (box) override for a field placement in the
 * DisplayDesigner. Sets `slot.fieldDesign` via `PLACED_UPDATE`; "Inherit"
 * clears it so the display's / view's `defaultFieldDesign` governs. Mirrors
 * `PlacementVisibilitySection`. Renders nothing without a placer/placement.
 */
export function PlacementFieldDesignSection({ placementId }: { placementId?: string }) {
    const t = useT();
    const placer = useElementPlacerStateOptional<PlacedField>();
    const placement = placementId
        ? placer?.state.elements.find((e) => e.id === placementId)
        : undefined;

    if (!placer || !placementId || !placement) return null;

    const value: FieldDesignMode | '' = placement.fieldDesign ?? '';
    const onChange = (next: string) => {
        placer.dispatch({
            type: 'PLACED_UPDATE',
            id: placementId,
            data: { fieldDesign: (next || undefined) as FieldDesignMode | undefined } as Partial<PlacedField>,
        });
    };

    return (
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1, mt: 1 }}>
            <Typography variant="subtitle2" sx={{ px: 0.5 }}><T>Field design</T></Typography>
            <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, pb: 0.5, display: 'block' }}>
                <T>Override the box framing for this field. Inherit uses the display's default.</T>
            </Typography>
            <TextField
                select
                size="small"
                fullWidth
                value={value}
                onChange={(e) => onChange(e.target.value)}
            >
                <MenuItem value="">{t('Inherit (display default)')}</MenuItem>
                <MenuItem value="boxWhenLabeled">{t('Box when labelled')}</MenuItem>
                <MenuItem value="box">{t('Always show in a box')}</MenuItem>
                <MenuItem value="none">{t('No box (plain value)')}</MenuItem>
            </TextField>
        </Box>
    );
}
