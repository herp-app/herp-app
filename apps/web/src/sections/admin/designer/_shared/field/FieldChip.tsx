import type { IField, IFieldWidget } from 'herp-types';
import { Box, Typography } from '@mui/material';
import WebIcon from '@mui/icons-material/Web';
import { useMemo } from 'react';
import { useResolvedField, useResolvedWidget, extractWidgetHid } from './useResolved';
import { useLayoutDesignerDispatch } from '../../layouts/LayoutDesignerContext';
import { useSelection } from '../SelectionContext';
import { PreviewSlot } from './FieldPreview';
import { isEmbeddedHid, type EmbeddedLayout, type PlacedField } from '../layout/placedField';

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

    // Resolve the field via the unified resolver — change-set, saved
    // snapshot, then the embedded `loadedField` fallback (`useResolved.ts`).
    const fieldRaw = useResolvedField(placement.fieldHid, loadedField);

    // Resolve the input widget. Yup-reference transform stores
    // `defaultInputWidget` as a hid string after edit; the widget data
    // lives in a parallel `inputWidget` ChangeOp. Inline the embedded
    // shape so `<FieldPreview>` can render the right widget.
    const widgetHidFromField = useMemo(
        () => extractWidgetHid(fieldRaw?.defaultInputWidget),
        [fieldRaw],
    );
    const embeddedWidget = useMemo<IFieldWidget | undefined>(() => {
        const w = fieldRaw?.defaultInputWidget;
        if (w && typeof w === 'object' && 'widgetType' in w) return w as IFieldWidget;
        return undefined;
    }, [fieldRaw]);
    const resolvedWidget = useResolvedWidget(widgetHidFromField ?? '', 'input', embeddedWidget);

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
            {/* Use `<PreviewSlot>` (two-phase mount) instead of `<FieldPreview>`
                directly so the canvas survives heavy re-render cascades like
                closing the layout-design modal — MUI Autocompletes / Poppers
                portal into document.body, and a synchronous unmount + remount
                in the same tick races the portal cleanup ("Node.removeChild:
                not a child"). The slot key is the placement's fieldHid so a
                widget swap (different field selected) still triggers the
                two-phase remount. */}
            <PreviewSlot
                slotKey={`canvas::${placement.fieldHid}`}
                field={field}
                mode="input"
            />
        </Box>
    );
}
