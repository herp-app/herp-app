import type { IField, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import WidgetsIcon from '@mui/icons-material/Widgets';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { useContext, useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { useChange } from '../save/DesignerSave';
import { useElementPlacer } from '../layout/ElementPlacer';
import type { PlacedField } from '../layout/placedField';
import { WidgetConfigurator } from './WidgetConfigurator';
import { FieldEditContext } from './WidgetChooserButton';

/**
 * Per-placement widget override picker — the surviving `slot.widget`
 * mechanism after Path B (see `notes/WIDGET_OVERRIDES_MIGRATION.md`).
 * Reads the active placement's `widget` from ElementPlacer state, commits
 * changes via `PLACED_UPDATE`. Independent of the field's
 * `defaultInputWidget` / `defaultDisplayWidget`.
 *
 * Renders as a button inside FieldEdit's "Widgets" fieldset, above the two
 * default-widget choosers. Showing "Use default widget" when no override is
 * set. Wired into the surrounding FieldEdit form via a synthetic schema
 * slot mapped to this component through `overrides.componentByPath`.
 *
 * Mounted only when FieldEdit has a `placementId` AND an ElementPlacer is
 * in scope (FormDesigner / DisplayDesigner). The FieldEdit layout builder
 * omits the placeholder slot otherwise so this component never renders in
 * a vacuum.
 */

type Mode = 'input' | 'display';

interface PlacementWidgetChooserButtonProps extends IFieldsInputWidgetProps<unknown> {
    /** FormDesigner → 'input'; DisplayDesigner → 'display'. Selects which
     *  widget pool (input vs display) the picker offers. */
    mode: Mode;
    /** The placement currently being edited. */
    placementId: string;
}

function PlacementWidgetChooserButtonInner(props: PlacementWidgetChooserButtonProps) {
    const { mode, placementId } = props;
    const ctx = useContext(FieldEditContext);
    const placer = useElementPlacer<PlacedField>();
    const [open, setOpen] = useState(false);

    // Document/block widgets pull in a full layout editor; widen the dialog
    // to match the regular WidgetChooserButton's behaviour.
    const isLayoutCapableField = ctx?.field?.fieldType === 'document'
        || ctx?.field?.fieldType === 'block';

    const placement = useMemo<PlacedField | undefined>(() => {
        return placer.state.elements.find((e) => e.id === placementId);
    }, [placer.state.elements, placementId]);

    const currentWidgetHid = placement?.widget;

    // Resolve a meaningful button label. The widget may live as a pending
    // `widgetChange` (just picked, not saved) OR as a hid pointing at an
    // already-saved widget. Pending changes win — they reflect what the
    // user just did. Otherwise fall back to the hid string until the
    // surrounding tree fetches the widget's label.
    const widgetChange = useChange(mode === 'input' ? 'inputWidget' : 'displayWidget', currentWidgetHid ?? '');
    const resolvedLabel = useMemo<string | null>(() => {
        if (!currentWidgetHid) return null;
        if (widgetChange?.kind === 'create' || widgetChange?.kind === 'update') {
            const data = widgetChange.data as { label?: unknown };
            if (typeof data.label === 'string') return data.label;
        }
        return null;
    }, [currentWidgetHid, widgetChange]);

    const handleCommit = (widget: IFieldWidget | null) => {
        // WidgetConfigurator already pushed the widget create/update via its
        // own `inputWidget`/`displayWidget` channel — we only need to
        // point the placement at the new (or null) widget hid.
        // Note: do NOT close the dialog here. `handleCommit` fires not just
        // on widget-type clicks but also on every settings edit (the
        // settings Form's onChange routes through `commitFieldRef` →
        // `onWidgetCommit` too), so closing here would dismiss the modal
        // mid-edit. Leave the close to the user (X button / backdrop).
        const newHid = widget && widget._hid ? String(widget._hid) : undefined;
        placer.dispatch({
            type: 'PLACED_UPDATE',
            id: placementId,
            data: { widget: newHid } as Partial<PlacedField>,
        });
    };

    const handleReset = () => {
        placer.dispatch({
            type: 'PLACED_UPDATE',
            id: placementId,
            data: { widget: undefined } as Partial<PlacedField>,
        });
    };

    if (!ctx) {
        return (
            <Typography variant="caption" color="error">
                FieldEditContext missing — render `&lt;PlacementWidgetChooserButton&gt;` inside `&lt;FieldEdit&gt;`.
            </Typography>
        );
    }

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>Widget for this placement</T>
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<WidgetsIcon />}
                        onClick={() => setOpen(true)}
                        sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0 }}
                    >
                        {currentWidgetHid
                            ? (resolvedLabel ?? currentWidgetHid)
                            : <T>Use default widget</T>}
                    </Button>
                    {currentWidgetHid && (
                        <IconButton
                            size="small"
                            onClick={handleReset}
                            title="Reset to field default"
                        >
                            <RestartAltIcon fontSize="small" />
                        </IconButton>
                    )}
                </Box>
            </Box>

            <Dialog
                open={open}
                onClose={() => setOpen(false)}
                maxWidth={isLayoutCapableField ? false : 'lg'}
                fullWidth={!isLayoutCapableField}
                PaperProps={isLayoutCapableField
                    ? { sx: { width: '80vw', height: '80vh', maxHeight: '80vh' } }
                    : undefined}
            >
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>{mode === 'input' ? 'Select Placement Input Widget' : 'Select Placement Display Widget'}</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <WidgetConfigurator
                        hid={ctx.outerFieldHid}
                        mode={mode}
                        field={ctx.field as IField}
                        previewValue={ctx.previewValue}
                        onWidgetCommit={handleCommit}
                        nameMode="variant"
                        // Bind the selector to THIS placement's widget, not
                        // the field's `defaultInputWidget`. Without this
                        // override the selector would UPDATE the field
                        // default's widget on every placement-level pick,
                        // silently rewriting the field's default for every
                        // other placement of the same field. `null` when
                        // no override exists yet so the next pick CREATEs
                        // a fresh widget instead of editing the default.
                        existingWidgetHidOverride={currentWidgetHid ?? null}
                    />
                </DialogContent>
            </Dialog>
        </>
    );
}

/** Factory: bake `mode` + `placementId` into a stable component identity for
 *  `overrides.componentByPath`. The override system passes only the standard
 *  `IFieldsInputWidgetProps`, so we close over the extras here. */
export function makePlacementWidgetChooserButton(
    mode: Mode,
    placementId: string,
): React.ComponentType<IFieldsInputWidgetProps<unknown>> {
    return (props) => (
        <PlacementWidgetChooserButtonInner
            {...props}
            mode={mode}
            placementId={placementId}
        />
    );
}
