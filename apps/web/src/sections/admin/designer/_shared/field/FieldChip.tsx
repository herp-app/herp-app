import type { IField, IFieldWidget } from 'herp-types';
import { Box, Chip, Typography } from '@mui/material';
import WebIcon from '@mui/icons-material/Web';
import { useMemo } from 'react';
import { useResolvedField, useResolvedWidget, extractWidgetHid } from './useResolved';
import { useLayoutDesignerDispatch } from '../../layouts/LayoutDesignerContext';
import { useSelection } from '../SelectionContext';
import { PreviewSlot } from './FieldPreview';
import { isEmbeddedHid, type EmbeddedLayout, type PlacedField } from '../layout/placedField';
import { useDesignerMode } from '../state/designerMode.atom';
import useConfiguration from '../../../../../utils/useConfiguration';

/**
 * Canvas rendering of a placed field: a real widget preview through
 * `<FieldPreview>` so the user sees how the field will look in production.
 * Click selects the field for the right-sidebar `<FieldEdit>`. Embedded-layout
 * placements render a labeled card instead — they aren't entity fields and
 * don't have a widget to preview.
 *
 * The preview side (input vs display) comes from `useDesignerMode()` — the
 * surrounding designer's `DesignerModeBoundary` sets the atom. `'all'`
 * defaults to the input widget for the inline preview since FieldPreview
 * renders one widget at a time.
 *
 * `structureMode` renders a compact info chip (label · name + fieldType) instead
 * of the live widget — used by the DisplayDesigner before the user picks a
 * preview content. `previewValue` is the live value seeded into the widget
 * preview (DisplayDesigner preview mode).
 */
export function FieldChip({
    placement, field: loadedField, embedded,
    structureMode = false, previewValue,
}: {
    placement: PlacedField;
    field?: IField;
    embedded?: EmbeddedLayout;
    structureMode?: boolean;
    previewValue?: unknown;
}) {
    const designerMode = useDesignerMode();
    const mode: 'input' | 'display' = designerMode === 'display' ? 'display' : 'input';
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
                    setSelection({ fieldHid: placement.fieldHid, placementId: placement.id });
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

    // Cross-entity reuse path: when a field is dropped from the advanced
    // palette and belongs to a different entity, the host's `fieldsByHid`
    // (built from the current `form.entity.fields`) has no entry for it
    // until the entity-update lands AND a save+reload happens. To keep the
    // canvas chip useful in flight, fetch the field directly when no
    // `loadedField` was provided. Skipped for tempHids / sim-hids — those
    // only exist in DesignerSave and `useResolvedField` resolves them via
    // the change-set anyway.
    const shouldFetchField = !loadedField
        && !!placement.fieldHid
        && !placement.fieldHid.startsWith('__tmp_')
        && !placement.fieldHid.startsWith('__sim_')
        && !isEmbeddedHid(placement.fieldHid);
    const fetchedField = useConfiguration<IField>(
        shouldFetchField ? `/fields/${placement.fieldHid}` : undefined,
    );
    const loadedFallback = loadedField ?? fetchedField.data ?? undefined;

    // Resolve the field via the unified resolver — change-set, saved
    // snapshot, then the embedded `loadedFallback` (`useResolved.ts`).
    const fieldRaw = useResolvedField(placement.fieldHid, loadedFallback);

    // Resolve the widget for the current mode. Priority: per-placement
    // override (`placement.widget`, set via PlacementWidgetChooserButton
    // and stored in `slot.widget`) > field's own default. Without the
    // placement-override branch the canvas preview is locked to the
    // field-level default and a fresh placement pick has no visible
    // effect — silently making "Replace widget for this position" feel
    // broken. The hid reference may live in a parallel
    // `inputWidget`/`displayWidget` ChangeOp; inline the embedded shape
    // so `<FieldPreview>` can render the right widget.
    const widgetField: keyof IField = mode === 'input'
        ? 'defaultInputWidget'
        : 'defaultDisplayWidget';
    const widgetHidFromField = useMemo(
        () => extractWidgetHid(fieldRaw?.[widgetField]),
        [fieldRaw, widgetField],
    );
    const placementWidgetHid = placement.widget && String(placement.widget) ? String(placement.widget) : undefined;
    const effectiveWidgetHid = placementWidgetHid ?? widgetHidFromField;
    const embeddedWidget = useMemo<IFieldWidget | undefined>(() => {
        // Only fall back to the field's embedded widget when no placement
        // override is active — otherwise we'd seed the resolver with the
        // wrong widget data and the override would never bind.
        if (placementWidgetHid) return undefined;
        const w = fieldRaw?.[widgetField];
        if (w && typeof w === 'object' && 'widgetType' in w) return w as IFieldWidget;
        return undefined;
    }, [fieldRaw, widgetField, placementWidgetHid]);
    const resolvedWidget = useResolvedWidget(effectiveWidgetHid ?? '', mode, embeddedWidget);

    const field = useMemo<IField | undefined>(() => {
        if (!fieldRaw) return undefined;
        if (!resolvedWidget) return fieldRaw;
        return { ...fieldRaw, [widgetField]: resolvedWidget } as IField;
    }, [fieldRaw, resolvedWidget, widgetField]);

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
                setSelection({ fieldHid: placement.fieldHid, placementId: placement.id });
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
            {structureMode ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 0.5 }}>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {field.label ?? field.name}
                        <Box component="span" sx={{ color: 'text.disabled', ml: 0.5 }}>
                            · {field.name}
                        </Box>
                    </Typography>
                    <Chip size="small" label={field.fieldType} sx={{ height: 18, fontSize: 10 }} />
                </Box>
            ) : (
                /* Use `<PreviewSlot>` (two-phase mount) instead of `<FieldPreview>`
                   directly so the canvas survives heavy re-render cascades like
                   closing the layout-design modal — MUI Autocompletes / Poppers
                   portal into document.body, and a synchronous unmount + remount
                   in the same tick races the portal cleanup ("Node.removeChild:
                   not a child"). The slot key is the placement's fieldHid so a
                   widget swap (different field selected) still triggers the
                   two-phase remount. */
                <PreviewSlot
                    slotKey={`canvas::${placement.fieldHid}::${mode}`}
                    field={field}
                    mode={mode}
                    widget={resolvedWidget ?? undefined}
                    initialValue={previewValue}
                />
            )}
        </Box>
    );
}
