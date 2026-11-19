import type { IField, IFieldsInputWidgetProps, IFieldTypeInformation, IFieldWidget, IListResponse } from 'herp-types';
import { Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from "herp-ui";
import { fieldTypeOf } from 'herp-types';
import {
    Box,
    Button,
    IconButton,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LockIcon from '@mui/icons-material/Lock';
import WidgetsIcon from '@mui/icons-material/Widgets';
import AltRouteIcon from '@mui/icons-material/AltRoute';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import React, { createContext, useContext, useMemo, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { Modal } from '../../../../../app/modal/Modal';
import { getHid } from '../../../../../utils/helper';
import { newTempHid } from '../save/references';
import { useDesignerSave } from '../save/DesignerSave';
import { useElementPlacerStateOptional } from '../layout/ElementPlacer';
import type { PlacedField } from '../layout/placedField';
import { useResolvedWidget } from '../field/useResolved';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';
import { WidgetConfigurator } from './WidgetConfigurator';

/**
 * @file The widget chooser of a field settings panel, one per role (input or display). It shows the
 * default widget of the field or a widget that is set only for this placement.
 */

/**
 * Unified widget chooser (one per role) for a field-settings panel. Replaces
 * the old split of `WidgetChooserButton` (default) + `PlacementWidgetChooserButton`
 * (override) with a single stateful control:
 *
 *   - **Default active** (`placement.widget` unset): the field's
 *     `defaultInputWidget` / `defaultDisplayWidget` applies everywhere.
 *     Actions: *override here* (duplicates the default into a placement-only
 *     widget) · *edit default* (behind a warning — it changes every placement).
 *   - **Overridden** (`placement.widget` set): a placement-only widget applies.
 *     Actions: *reset to default* · *edit this widget*.
 *
 * The blue button shows the active widget's TYPE label (not its hid) plus a
 * state icon. The modal content is the unchanged `WidgetConfigurator`.
 *
 * Plugged into a Form via `overrides.componentByPath` for `defaultInputWidget`
 * / `defaultDisplayWidget`. The host wraps the form in `FieldEditContext` so
 * the chooser sees the outer field + the active placement.
 *
 * The placement key a chooser overrides follows its role: the input chooser
 * always writes `widget`; the display chooser writes `widget` in the display
 * designer and `displayWidget` (captioned "Read widget") when the context sets
 * `displayOverrideKey: 'displayWidget'` — the form designer's read widget of a
 * form placement, which display hosts render instead of `widget`.
 */

interface FieldEditCtx {
    outerFieldHid: string;
    field: IField;
    previewValue?: unknown;
    /** Active ElementPlacer placement id — enables the per-placement override
     *  state. Absent (e.g. entity field editor) → default-only chooser. */
    placementId?: string;
    /** Per-chooser-role lock flags for THIS editor's own chooser. */
    lockInputWidgets?: boolean;
    lockDisplayWidgets?: boolean;
    /** Per-chooser-role locks forwarded to the nested items `<FieldEdit>`. */
    lockItemsInputWidgets?: boolean;
    lockItemsDisplayWidgets?: boolean;
    /** Field default widgets resolved to full embedded `IFieldWidget`s — used
     *  for the button's type label, `DefaultValueOverride`, and as the seed
     *  when duplicating the default into a placement override. */
    resolvedInputWidget?: IFieldWidget;
    resolvedDisplayWidget?: IFieldWidget;
    /** Gate for the nested field-type pickers (items chooser, structure
     *  editor — `role` names the asking picker). Set by hosts that constrain
     *  authorable types (e.g. a dynamic document schema's
     *  `allowedFieldTypes`); absent → all types offered. */
    fieldTypeFilter?: (type: IFieldTypeInformation, role: 'items' | 'structure') => boolean;
    /** Placement key the DISPLAY chooser overrides: `widget` (default; the display
     *  designer) or `displayWidget` (the form designer's read widget). The input
     *  chooser always overrides `widget`. */
    displayOverrideKey?: PlacementOverrideKey;
}

/** Placement keys a widget chooser can override. */
export type PlacementOverrideKey = 'widget' | 'displayWidget';

export const FieldEditContext = createContext<FieldEditCtx | null>(null);

type Mode = 'input' | 'display';
type WidgetValue = IFieldWidget | string | null | undefined;

interface Props {
    mode: Mode;
    /** Commits an edit of the field's DEFAULT widget (the form value of the
     *  `defaultInputWidget` / `defaultDisplayWidget` setting it stands in for). */
    onChange: (value: WidgetValue) => void;
    onBlur?: (value: WidgetValue) => void;
}

/** The placement key a chooser of `mode` overrides (see FieldEditCtx.displayOverrideKey). */
export function placementOverrideKey(mode: Mode, displayOverrideKey?: PlacementOverrideKey): PlacementOverrideKey {
    return mode === 'display' ? (displayOverrideKey ?? 'widget') : 'widget';
}

/** Caption of a chooser: its role, or "Read widget" for a placement's read widget. */
export function widgetChooserCaption(mode: Mode, overrideKey: PlacementOverrideKey): string {
    if (overrideKey === 'displayWidget') return 'Read widget';
    return mode === 'input' ? 'Input Widget' : 'Display Widget';
}

/** What the configurator modal is currently editing. */
type EditTarget = { hidOverride: string | null | undefined; isDefault: boolean };

function WidgetChooser(props: Props) {
    const { onChange, onBlur, mode } = props;
    const t = useT();
    const ctx = useContext(FieldEditContext);
    const placer = useElementPlacerStateOptional<PlacedField>();
    const { pushChange } = useDesignerSave();
    const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
    const [warnOpen, setWarnOpen] = useState(false);

    const isLayoutCapableField = ctx?.field?.fieldType === 'document' || ctx?.field?.fieldType === 'block';
    const channel = mode === 'input' ? 'inputWidget' : 'displayWidget';

    // Placement override (only when a placement is in scope).
    const placement = useMemo<PlacedField | undefined>(
        () => (ctx?.placementId && placer ? placer.state.elements.find((e) => e.id === ctx.placementId) : undefined),
        [ctx?.placementId, placer],
    );
    const overrideKey = placementOverrideKey(mode, ctx?.displayOverrideKey);
    const overrideHid = placement?.[overrideKey];
    const isOverridden = !!overrideHid;
    const canOverride = !!ctx?.placementId && !!placer;

    // Resolve the active widget (override wins) to read its widgetType for the
    // type label + to seed a duplicate.
    const defaultWidget = mode === 'input' ? ctx?.resolvedInputWidget : ctx?.resolvedDisplayWidget;
    const overrideWidget = useResolvedWidget(overrideHid ?? '', mode, undefined);
    const activeWidget = isOverridden ? overrideWidget : defaultWidget;

    // Active widget TYPE label, matched from the field-type's widget catalogue.
    const fieldType = ctx?.field?.fieldType ?? '';
    const typesFilter = fieldType ? JSON.stringify({ widgetType: mode, forFieldsOf: fieldTypeOf(fieldType) }) : '';
    const typesQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        typesFilter ? `/fieldWidgets/types?filter=${encodeURIComponent(typesFilter)}` : undefined,
    );
    const typeLabel = useMemo<string | null>(() => {
        const typeHid = activeWidget?.widgetType ? getHid(activeWidget.widgetType) : '';
        if (!typeHid) return null;
        const entry = (typesQuery.data?.data ?? []).find((wt) => getHid(wt._hid) === typeHid);
        return entry?.label ?? null;
    }, [activeWidget, typesQuery.data]);

    if (!ctx) {
        return (
            <Typography variant="caption" color="error">
                FieldEditContext missing — render WidgetChooser inside FieldEdit.
            </Typography>
        );
    }

    const locked = mode === 'input' ? ctx.lockInputWidgets : ctx.lockDisplayWidgets;
    const caption = widgetChooserCaption(mode, overrideKey);

    if (locked) {
        return (
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{caption}</T>
                </Typography>
                <Button variant="outlined" size="small" startIcon={<LockIcon />} disabled
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}>
                    <T>Managed by parent multiple field</T>
                </Button>
            </Box>
        );
    }

    const dispatchPlacement = (widgetHid: string | undefined) => {
        if (!ctx.placementId || !placer) return;
        const data: Partial<PlacedField> = { [overrideKey]: widgetHid };
        placer.dispatch({ type: 'PLACED_UPDATE', id: ctx.placementId, data });
    };

    // Override this placement: seed a placement-only widget from the current
    // default (type + config), then open the configurator bound to it. The type
    // can still be changed inside. No default to seed → fresh create.
    const handleOverride = () => {
        if (defaultWidget && defaultWidget.widgetType) {
            const tempHid = newTempHid(channel);
            const data = { ...(defaultWidget as IFieldWidget), _hid: tempHid as unknown as IFieldWidget['_hid'] };
            pushChange({ type: channel, op: { kind: 'create', tempHid, data } });
            dispatchPlacement(tempHid);
            setEditTarget({ hidOverride: tempHid, isDefault: false });
        } else {
            setEditTarget({ hidOverride: null, isDefault: false });
        }
    };

    const handleCommit = (widget: IFieldWidget | null) => {
        if (!editTarget) return;
        if (editTarget.isDefault) {
            onChange(widget);
            onBlur?.(widget);
        } else {
            dispatchPlacement(widget && widget._hid ? String(widget._hid) : undefined);
        }
    };

    const stateIcon = isOverridden ? <AltRouteIcon /> : <WidgetsIcon />;
    const stateTooltip = isOverridden ? 'Overridden for this placement' : 'Default widget (applies everywhere)';
    const buttonLabel = typeLabel ?? (isOverridden ? <T>Custom widget</T> : <T>Default</T>);

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{caption}</T>
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Tooltip title={<T>{stateTooltip}</T>}>
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={stateIcon}
                            onClick={() => {
                                if (isOverridden) setEditTarget({ hidOverride: overrideHid, isDefault: false });
                                else if (canOverride) setWarnOpen(true);
                                else setEditTarget({ hidOverride: undefined, isDefault: true });
                            }}
                            sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0 }}
                        >
                            {buttonLabel}
                        </Button>
                    </Tooltip>

                    {isOverridden ? (
                        <Tooltip title={<T>Reset to default widget</T>}>
                            <IconButton size="small" onClick={() => dispatchPlacement(undefined)}>
                                <RestartAltIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    ) : canOverride ? (
                        <Tooltip title={<T>Override for this placement</T>}>
                            <IconButton size="small" onClick={handleOverride}>
                                <CallSplitIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    ) : null}
                </Box>
            </Box>

            {/* "Edit default" confirmation — editing the default changes every
                placement, so offer overriding here instead. */}
            <Dialog role="alertdialog" open={warnOpen} onClose={() => setWarnOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle><T>Edit the default widget?</T></DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        <T>This widget is the field's default — editing it changes every place the field is shown. Override it here instead to change only this placement.</T>
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setWarnOpen(false)}><T>Cancel</T></Button>
                    <Button onClick={() => { setWarnOpen(false); handleOverride(); }}>
                        <T>Override here</T>
                    </Button>
                    <Button color="warning" onClick={() => { setWarnOpen(false); setEditTarget({ hidOverride: undefined, isDefault: true }); }}>
                        <T>Edit default anyway</T>
                    </Button>
                </DialogActions>
            </Dialog>

            <Modal
                open={editTarget !== null}
                label={t(caption)}
                size={isLayoutCapableField ? 'fullscreen' : 'lg'}
                onApply={() => setEditTarget(null)}
                onClose={() => setEditTarget(null)}
            >
                <Box sx={{ height: '100%', p: 2, boxSizing: 'border-box' }}>
                    {editTarget && (
                        <WidgetConfigurator
                            hid={ctx.outerFieldHid}
                            mode={mode}
                            field={ctx.field}
                            previewValue={ctx.previewValue}
                            onWidgetCommit={handleCommit}
                            // Default edit → bind to the field's default widget
                            // (no override). Override → bind to the placement's
                            // own widget hid, or `null` for a fresh create.
                            {...(editTarget.isDefault ? {} : { existingWidgetHidOverride: editTarget.hidOverride, nameMode: 'variant' as const })}
                        />
                    )}
                </Box>
            </Modal>
        </>
    );
}

/** Stable component for `componentByPath` overrides — input-widget chooser. */
export const InputWidgetChooser: React.ComponentType<IFieldsInputWidgetProps<WidgetValue>> = (props) => (
    <WidgetChooser mode="input" onChange={props.onChange} onBlur={props.onBlur} />
);

/** Stable component for `componentByPath` overrides — display-widget chooser. */
export const DisplayWidgetChooser: React.ComponentType<IFieldsInputWidgetProps<WidgetValue>> = (props) => (
    <WidgetChooser mode="display" onChange={props.onChange} onBlur={props.onBlur} />
);

export default WidgetChooser;
