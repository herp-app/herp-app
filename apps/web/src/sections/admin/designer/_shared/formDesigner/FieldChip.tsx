import type { IField, IFieldWidget, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import WebIcon from '@mui/icons-material/Web';
import { useMemo } from 'react';
import { useChange, useSavedSnapshot } from '../DesignerSave';
import { useLayoutDesignerDispatch } from '../../layouts/LayoutDesignerContext';
import { useSelection } from '../SelectionContext';
import FieldPreview from '../FieldPreview';
import { isEmbeddedHid, type EmbeddedLayout, type PlacedField } from './types';

/**
 * Canvas rendering of a placed field: real input-widget preview through
 * `<FieldPreview>` so the user sees how the field will look in production.
 * Click selects the field for the right-sidebar `<FieldEdit>`. Embedded-layout
 * placements render a labeled card instead — they aren't entity fields and
 * don't have a widget to preview.
 */
export function FieldChip({
    placement, field: loadedField, embedded,
}: {
    placement: PlacedField;
    field?: IField;
    embedded?: EmbeddedLayout;
}) {
    const { selection, setSelection } = useSelection();
    const layoutDispatch = useLayoutDesignerDispatch();
    const isSelected = selection.fieldHid === placement.fieldHid;

    // Embedded layouts render as a labeled card. Click selects so future
    // EmbeddedEdit panels can plug in via the sidebar.
    if (isEmbeddedHid(placement.fieldHid)) {
        return (
            <Box
                onClick={(e) => {
                    e.stopPropagation();
                    layoutDispatch({ type: 'DESELECT' });
                    setSelection({ fieldHid: placement.fieldHid });
                }}
                sx={{
                    p: 1,
                    borderRadius: 1,
                    cursor: 'pointer',
                    border: '1px solid',
                    borderColor: isSelected ? 'primary.main' : 'divider',
                    bgcolor: isSelected ? 'action.selected' : 'background.paper',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' },
                    transition: 'all 0.15s ease',
                }}
            >
                <WebIcon sx={{ fontSize: 18, color: 'info.main' }} />
                <Typography variant="body2" sx={{ color: 'info.main', flexGrow: 1 }}>
                    {embedded?.label ?? placement.label ?? placement.fieldHid}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.disabled' }}>embedded</Typography>
            </Box>
        );
    }

    // Live-merge the loaded field with any pending DesignerSave change for it.
    // FieldEdit pushes a full `field:update` snapshot on every change — read
    // here so canvas preview reflects label/widget edits live. For brand-new
    // fields (tempHid placements) loadedField is undefined; the create-op
    // carries the full field data and is the only source.
    //
    // Post-save fallback: once the change-set is cleared, a freshly-saved
    // field has neither a pending op nor (until refetch lands) a loadedField
    // entry. `useSavedSnapshot` returns the just-persisted data keyed by the
    // realHid so the canvas keeps rendering instead of going to "not found".
    const fieldChange = useChange('field', placement.fieldHid);
    const savedField = useSavedSnapshot<IField>('field', placement.fieldHid);
    const fieldRaw = useMemo<IField | undefined>(() => {
        if (fieldChange?.kind === 'create') {
            return { ...(fieldChange.data as IField), _hid: fieldChange.tempHid };
        }
        if (loadedField) {
            if (fieldChange?.kind !== 'update') return loadedField;
            return { ...loadedField, ...(fieldChange.data as Partial<IField>) } as IField;
        }
        if (fieldChange?.kind === 'update') {
            return { ...(fieldChange.data as IField), _hid: fieldChange.hid } as IField;
        }
        if (savedField) {
            return { ...savedField, _hid: placement.fieldHid } as IField;
        }
        return undefined;
    }, [loadedField, fieldChange, savedField, placement.fieldHid]);

    // Resolve the full input widget object. The form's reference-type
    // validation transforms `defaultInputWidget` to a hid string at edit
    // time, so a freshly-pushed `field:update` carries only the hid. The
    // widget data itself lives in the parallel `inputWidget` ChangeOp — read
    // it here and restore the embedded shape for preview rendering.
    const widgetHidFromField = useMemo<string | undefined>(() => {
        const w = fieldRaw?.defaultInputWidget;
        if (!w) return undefined;
        if (typeof w === 'string') return w;
        if (typeof w === 'object' && '_hid' in w && w._hid) return String(w._hid);
        return undefined;
    }, [fieldRaw]);
    const widgetChange = useChange('inputWidget', widgetHidFromField ?? '');
    const savedWidget = useSavedSnapshot<IValues>('inputWidget', widgetHidFromField ?? '');
    const resolvedWidget = useMemo<IFieldWidget | undefined>(() => {
        if (widgetChange?.kind === 'create') {
            return { ...(widgetChange.data as IValues), _hid: widgetChange.tempHid } as IFieldWidget;
        }
        if (widgetChange?.kind === 'update') {
            return { ...(widgetChange.data as IValues), _hid: widgetChange.hid } as IFieldWidget;
        }
        // No pending widget change — keep whatever shape the field already
        // carries (embedded object on first load, or undefined when the
        // loaded value is just a hid string).
        const w = fieldRaw?.defaultInputWidget;
        if (w && typeof w === 'object' && 'widgetType' in w) return w as IFieldWidget;
        // Post-save fallback: widget was just persisted, change-set cleared
        // and field carries only the hid — recover the data from savedWidget.
        if (savedWidget && widgetHidFromField) {
            return { ...savedWidget, _hid: widgetHidFromField } as IFieldWidget;
        }
        return undefined;
    }, [widgetChange, fieldRaw, savedWidget, widgetHidFromField]);

    const field = useMemo<IField | undefined>(() => {
        if (!fieldRaw) return undefined;
        if (!resolvedWidget) return fieldRaw;
        return { ...fieldRaw, defaultInputWidget: resolvedWidget } as IField;
    }, [fieldRaw, resolvedWidget]);

    if (!field) {
        return (
            <Box sx={{ p: 1, color: 'text.secondary', fontStyle: 'italic', fontSize: 13 }}>
                Field {placement.fieldHid} not found in entity.
            </Box>
        );
    }

    return (
        <Box
            onClick={(e) => {
                e.stopPropagation();
                // Clear any layout-element selection so the sidebar switches
                // back to FieldEdit for this field.
                layoutDispatch({ type: 'DESELECT' });
                setSelection({ fieldHid: placement.fieldHid });
            }}
            sx={{
                p: 1,
                borderRadius: 1,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: isSelected ? 'primary.main' : 'transparent',
                bgcolor: isSelected ? 'action.selected' : 'transparent',
                '&:hover': { borderColor: isSelected ? 'primary.main' : 'divider', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            <FieldPreview field={field} mode="input" />
        </Box>
    );
}
