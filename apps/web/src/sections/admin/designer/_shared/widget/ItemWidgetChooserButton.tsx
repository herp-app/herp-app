import type { IField, IFieldsInputWidgetProps, IFieldWidget, IListResponse, IValues } from 'herp-types';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Text } from "herp-ui";
import { fieldTypeOf } from 'herp-types';
import type { ComponentType } from 'react';
import {
    Box,
    Tooltip,
} from '@mui/material';
import WidgetsIcon from '@mui/icons-material/Widgets';
import AltRouteIcon from '@mui/icons-material/AltRoute';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { useMemo, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { newTempHid } from '../save/references';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedField, useResolvedWidget } from '../field/useResolved';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';
import { WidgetConfigurator, type WidgetMode } from './WidgetConfigurator';
import btn from "../../../../../ui/buttons/buttonLayout.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The widget chooser for the items of a multiple field. It shows the default widget of the
 * items field or a widget that is set only for this multiple widget.
 */

/**
 * Picker for a FieldMultiple's per-item widget, mirroring the field-level
 * `WidgetChooser`'s Default + Override model but scoped to the ITEMS field:
 *
 *   - **Default active** (`configuration.itemWidget` unset): the item field's
 *     own `defaultInput/DisplayWidget` renders each item. Actions: *override
 *     here* (a parent-widget-only item widget) · *edit item default* (behind a
 *     warning — it changes the item field's default everywhere).
 *   - **Overridden** (`configuration.itemWidget` set): a parent-widget-only
 *     item widget applies. The button shows its widget-type label; actions:
 *     *reset to default* · *edit this widget*.
 *
 * The override value lives in the surrounding config-form value (`value` /
 * `onChange`), wired via `overrides.componentByPath`. Editing the item default
 * pushes a `field:update` on the items field directly (the WidgetConfigurator's
 * own channel), so it never touches the parent's itemWidget slot.
 */
interface ItemWidgetChooserButtonProps extends IFieldsInputWidgetProps<unknown> {
    mode: WidgetMode;
    /** The multiple's items field — object (preferred) or its hid string. */
    items: IField | string;
}

/** What the configurator modal is currently editing. */
type EditTarget = { override: boolean; hidOverride: string | null | undefined };

function ItemWidgetChooserButtonInner({ mode, items, value, onChange }: ItemWidgetChooserButtonProps) {
    const { pushChange } = useDesignerSave();
    const t = useT();
    const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
    const [warnOpen, setWarnOpen] = useState(false);

    const overrideHid = value ? getHid(value as Parameters<typeof getHid>[0]) : undefined;
    const isOverridden = !!overrideHid;
    const itemsFieldProp = items && typeof items === 'object' ? (items as IField) : undefined;
    const itemsHid = typeof items === 'string'
        ? items
        : (itemsFieldProp?._hid ? getHid(itemsFieldProp._hid as Parameters<typeof getHid>[0]) : '');

    // Resolve the full items field from the designer store (→ change → embedded
    // fallback) so the item field's own default widget (and field type) are
    // available even when the parent's `.items` object omits them.
    const resolvedItemsField = useResolvedField(itemsHid ?? '', itemsFieldProp);
    const itemsField = resolvedItemsField ?? itemsFieldProp;

    // Item field's OWN default widget (renders each item when there's no
    // override). May be a hid reference not carried in the store, so fetch it.
    const defaultRef = mode === 'input' ? itemsField?.defaultInputWidget : itemsField?.defaultDisplayWidget;
    const defaultHid = defaultRef ? getHid(defaultRef as Parameters<typeof getHid>[0]) : '';
    const defaultInline = defaultRef && typeof defaultRef === 'object' && 'widgetType' in defaultRef
        && (defaultRef as IFieldWidget).widgetType ? (defaultRef as IFieldWidget) : undefined;
    const defaultFetch = useConfiguration<IFieldWidget>(
        defaultHid && !defaultInline && !defaultHid.startsWith('__tmp_') ? `/fieldWidgets/${defaultHid}` : undefined,
    );
    const itemDefaultWidget = useResolvedWidget(defaultHid, mode, defaultInline ?? defaultFetch.data ?? undefined);

    // Override widget (the parent's per-item widget) — stored as a hid string in
    // the config, so fetch it to read its widget type for the label.
    const overrideFetch = useConfiguration<IFieldWidget>(
        overrideHid && !overrideHid.startsWith('__tmp_') ? `/fieldWidgets/${overrideHid}` : undefined,
    );
    const overrideWidget = useResolvedWidget(overrideHid ?? '', mode, overrideFetch.data ?? undefined);
    const activeWidget = isOverridden ? overrideWidget : itemDefaultWidget;

    // Active widget TYPE label, matched from the items field-type's catalogue.
    const itemFieldType = itemsField?.fieldType ?? '';
    const typesFilter = itemFieldType
        ? JSON.stringify({ widgetType: mode, forFieldsOf: fieldTypeOf(itemFieldType) })
        : '';
    const typesQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        typesFilter ? `/fieldWidgets/types?filter=${encodeURIComponent(typesFilter)}` : undefined,
    );
    const typeLabel = useMemo<string | null>(() => {
        const typeHid = activeWidget?.widgetType ? getHid(activeWidget.widgetType) : '';
        if (!typeHid) return null;
        const entry = (typesQuery.data?.data ?? []).find((wt) => getHid(wt._hid) === typeHid);
        return entry?.label ?? null;
    }, [activeWidget, typesQuery.data]);

    // Override this item: seed a parent-widget-only item widget from the item
    // default (type + config), then open the configurator bound to it. No
    // default to seed → fresh create.
    const handleOverride = () => {
        if (itemDefaultWidget && itemDefaultWidget.widgetType) {
            const tempHid = newTempHid(mode === 'input' ? 'inputWidget' : 'displayWidget');
            const data = { ...(itemDefaultWidget as IFieldWidget), _hid: tempHid as unknown as IFieldWidget['_hid'] };
            pushChange({ type: mode === 'input' ? 'inputWidget' : 'displayWidget', op: { kind: 'create', tempHid, data } });
            onChange(String(tempHid));
            setEditTarget({ override: true, hidOverride: String(tempHid) });
        } else {
            setEditTarget({ override: true, hidOverride: null });
        }
    };

    const handleOverrideCommit = (widget: IFieldWidget | null) => {
        // WidgetConfigurator persisted the widget via its own channel; we only
        // point the parent's itemWidget slot at the chosen hid.
        onChange(widget && widget._hid ? String(widget._hid) : undefined);
    };

    // Editing the item's OWN default: push a FULL field:update (whole item field
    // + the new widget ref) rather than letting WidgetConfigurator push its
    // partial `{ [widgetField]: hid }` — the partial would replace the item
    // field in the designer store, dropping its fieldType (and everything else),
    // which empties the widget-type list ("no widgets for this field type").
    // The parent-supplied `.items` object is the stable, full base.
    const widgetFieldKey = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
    const handleDefaultCommit = (widget: IFieldWidget | null) => {
        const base = (itemsFieldProp ?? itemsField) as unknown as Record<string, unknown> | undefined;
        if (!base || !itemsHid) return;
        pushChange({
            type: 'field',
            op: {
                kind: 'update',
                hid: itemsHid,
                data: { ...base, [widgetFieldKey]: widget?._hid ? String(widget._hid) : undefined } as unknown as IValues,
            },
        });
    };

    const stateIcon = isOverridden ? <AltRouteIcon /> : <WidgetsIcon />;
    const stateTooltip = isOverridden ? 'Overridden for this widget' : 'Item default widget (applies to every item)';
    const buttonLabel = typeLabel ?? (isOverridden ? <T>Custom item widget</T> : <T>Item default</T>);

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Text className={`${u.block} ${u.mb05}`} variant="caption" color="muted">
                    <T>Item widget</T>
                </Text>
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Tooltip title={<T>{stateTooltip}</T>}>
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={stateIcon}
                            onClick={() => {
                                if (isOverridden) setEditTarget({ override: true, hidOverride: overrideHid });
                                else setWarnOpen(true);
                            }}
                            className={`${btn.startAligned} ${btn.grow}`}
                        >
                            {buttonLabel}
                        </Button>
                    </Tooltip>
                    {isOverridden && (
                        <Tooltip title={<T>Reset to item default</T>}>
                            <IconButton size="small" onClick={() => onChange(undefined)}>
                                <RestartAltIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>

            {/* Default state → edit the item's shared default or override here. */}
            <Dialog role="alertdialog" open={warnOpen} onClose={() => setWarnOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle><T>Edit the item default, or override here?</T></DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        <T>This is the item field's default widget — editing it changes every place the item field is shown. Override it here to change only this widget's items.</T>
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setWarnOpen(false)}><T>Cancel</T></Button>
                    <Button onClick={() => { setWarnOpen(false); handleOverride(); }}>
                        <T>Override here</T>
                    </Button>
                    <Button color="warning" onClick={() => { setWarnOpen(false); setEditTarget({ override: false, hidOverride: undefined }); }}>
                        <T>Edit item default anyway</T>
                    </Button>
                </DialogActions>
            </Dialog>

            {itemsHid && (
                <Modal
                    open={editTarget !== null}
                    label={mode === 'input' ? t('Select Item Input Widget') : t('Select Item Display Widget')}
                    size="lg"
                    onApply={() => setEditTarget(null)}
                    onClose={() => setEditTarget(null)}
                >
                    <Box sx={{ height: '100%', p: 2, boxSizing: 'border-box' }}>
                        {editTarget && (
                            <WidgetConfigurator
                                hid={itemsHid}
                                mode={mode}
                                field={itemsField}
                                // Override → bind to the parent's per-item widget
                                // hid (or `null` for a fresh create), commit into
                                // the config value, variant-named. Edit item default
                                // → no override and no onWidgetCommit, so the
                                // configurator edits the items field's own default
                                // widget directly (normal naming).
                                {...(editTarget.override
                                    ? { onWidgetCommit: handleOverrideCommit, existingWidgetHidOverride: editTarget.hidOverride, nameMode: 'variant' as const }
                                    : { onWidgetCommit: handleDefaultCommit })}
                            />
                        )}
                    </Box>
                </Modal>
            )}
        </>
    );
}

/** Factory: bake `mode` + `items` into a stable component for
 *  `overrides.componentByPath` (which only passes IFieldsInputWidgetProps). */
export function makeItemWidgetChooserButton(
    mode: WidgetMode,
    items: IField | string,
): ComponentType<IFieldsInputWidgetProps<unknown>> {
    return (props) => <ItemWidgetChooserButtonInner {...props} mode={mode} items={items} />;
}
