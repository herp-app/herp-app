import type { IField, IFieldsInputWidgetProps, ISchema, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, List, ListItemButton, ListItemText, ListSubheader, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import WidgetsIcon from '@mui/icons-material/Widgets';
import CheckIcon from '@mui/icons-material/Check';
import LockIcon from '@mui/icons-material/Lock';
import React, { useCallback, useContext, useMemo, useRef, useState } from 'react';
import useContent from '../../../../utils/useContent';
import { getHid } from '../../../../utils/helper';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import Form from '../../../../components/forms/Form';
import WidgetPreview, { type WidgetTypeEntry } from './WidgetPreview';

/**
 * Context to override which field the WidgetChooser operates on.
 * Used when rendering widget choosers for the items field inline within
 * the multiple field's edit panel.
 */
export const WidgetChooserFieldContext = React.createContext<string | undefined>(undefined);

/**
 * When true, the widget chooser renders as disabled with an info message.
 * Used when the items field is a child of a multiple field — widget selection
 * is managed from the parent multiple field's edit panel instead.
 */
export const WidgetChooserLockedContext = React.createContext<boolean>(false);

/**
 * Fallback for callers that use the chooser OUTSIDE FormDesigner (e.g. DisplayDesigner's
 * per-placement widget override). Provides the "outer field" — the field whose widget is
 * being chosen — so the chooser knows the field type to filter widgets, what to preview,
 * and the widget name/bundle to build. Inside FormDesigner this is unused because the
 * field info comes from FormDesigner state via `editFieldById`.
 */
export const WidgetChooserOuterFieldContext = React.createContext<IField | undefined>(undefined);

/**
 * Optional preview value to seed the chooser's `WidgetPreview` initial state. DisplayDesigner
 * passes the value from the user-selected preview content so display widgets render real data
 * (otherwise they get `null` and most widgets render nothing).
 */
export const WidgetChooserPreviewValueContext = React.createContext<unknown>(undefined);

type WidgetChooserMode = 'input' | 'display';

/**
 * Build a widget value object for dispatching into the FormDesigner state.
 * Shared between WidgetChooser and test harness to ensure identical behavior.
 */
export function buildWidgetValue(opts: {
    existingHid?: string;
    fieldName?: string;
    fieldBundle?: string;
    widgetTypeName: string;
    widgetTypeLabel: string;
    widgetTypeHid: string;
    configuration?: IValues;
}) {
    // Compose unique name from fieldName + widgetTypeName to avoid file collisions
    const name = opts.fieldName
        ? `${opts.fieldName}${opts.widgetTypeName.charAt(0).toUpperCase()}${opts.widgetTypeName.slice(1)}`
        : opts.widgetTypeName;
    return {
        _hid: opts.existingHid ?? '',
        type: 'fieldWidget' as const,
        bundle: opts.fieldBundle ?? 'Bundle.60225c7f7b6d3248e45a5f00',
        name,
        label: opts.widgetTypeLabel,
        widgetType: opts.widgetTypeHid,
        configuration: opts.configuration ?? {} as IValues,
    };
}

// Modal-internal state for the selected widget type + its configuration
interface ModalSelection {
    widgetType: WidgetTypeEntry;
    configuration: IValues;
}

function WidgetChooserBase(props: IFieldsInputWidgetProps<any> & { mode: WidgetChooserMode }) {
    const { value, onChange, onBlur, field, mode } = props;
    const [open, setOpen] = useState(false);
    const [selection, setSelection] = useState<ModalSelection | null>(null);
    const configActionRef = useRef<FormActionRef>(null);

    // Get the field type being edited from the form designer state
    // WidgetChooserFieldContext allows overriding which field we operate on
    // (used when rendering widget choosers for the items field inline)
    const contextFieldId = useContext(WidgetChooserFieldContext);
    const outerFieldFromContext = useContext(WidgetChooserOuterFieldContext);
    const previewValueFromContext = useContext(WidgetChooserPreviewValueContext);
    const { editFieldById, elements, subSlotAssignments, widgets } = useFormDesignerState();
    const designerDispatch = useFormDesignerDispatch();
    const effectiveFieldId = contextFieldId ?? editFieldById;
    const fieldToEditFromState = elements.find(e => e.id === effectiveFieldId);
    // Fallback to the WidgetChooserOuterFieldContext when used outside FormDesigner
    // (e.g. DisplayDesigner). The shape mirrors a designer element so the rest of the
    // chooser code can keep using `fieldToEdit.configuration` uniformly.
    const fieldToEdit = fieldToEditFromState ?? (outerFieldFromContext ? {
        id: outerFieldFromContext.name,
        configuration: outerFieldFromContext,
        parent: '',
    } : undefined);
    const editingFieldType = fieldToEdit?.configuration?.fieldType;

    // For multiple fields: find the items child's field type and configuration
    const itemsInfo = useMemo(() => {
        if (editingFieldType !== 'multiple' || !fieldToEdit) return undefined;
        const fieldHid = fieldToEdit.configuration._hid.toString();
        const itemsSlot = subSlotAssignments[fieldHid]?.['items'];
        const itemsId = itemsSlot?.[0];
        const itemsElement = itemsId ? elements.find(e => e.id === itemsId) : undefined;
        if (!itemsElement) return undefined;
        return { fieldType: itemsElement.configuration.fieldType, configuration: itemsElement.configuration };
    }, [editingFieldType, fieldToEdit, subSlotAssignments, elements]);
    const itemsFieldType = itemsInfo?.fieldType;

    // Check if this field is a child of a multiple field and get parent's widget type HID
    const parentMultipleInfo = useMemo(() => {
        if (!fieldToEdit?.parent) return undefined;
        const parentElem = elements.find(
            e => e.configuration._hid.toString() === fieldToEdit.parent || e.id === fieldToEdit.parent
        );
        if (!parentElem || parentElem.configuration.fieldType !== 'multiple') return undefined;
        const parentWidget = widgets[`${parentElem.id}:${mode}`]
            ?? parentElem.configuration[mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget'];
        if (!parentWidget || typeof parentWidget !== 'object') return undefined;
        const widgetTypeHid = parentWidget.widgetType ? getHid(parentWidget.widgetType) : null;
        return widgetTypeHid ? { widgetTypeHid } : undefined;
    }, [fieldToEdit, elements, widgets, mode]);

    // Fetch widget types for the current field type (non-multiple)
    const { data: widgetTypesResponse } = useContent<WidgetTypeEntry>(
        '/fieldWidgets/types',
        editingFieldType ? {
            filter: {
                widgetType: mode,
                forFieldsOf: `Field__${editingFieldType}`,
            } as any,
        } : undefined,
    );

    // For multiple fields: also fetch multiple:true widget types for the items' field type
    const { data: multipleWidgetTypesResponse } = useContent<WidgetTypeEntry>(
        '/fieldWidgets/types',
        (editingFieldType === 'multiple' && itemsFieldType) ? {
            filter: {
                widgetType: mode,
                forFieldsOf: `Field__${itemsFieldType}`,
                multiple: true,
            } as any,
        } : undefined,
    );

    // For child fields: fetch the parent's widget type to check if it has multiple:true
    const { data: parentWidgetTypeResponse } = useContent<WidgetTypeEntry>(
        '/fieldWidgets/types',
        parentMultipleInfo?.widgetTypeHid ? {
            filter: {
                _hid: parentMultipleInfo.widgetTypeHid,
            } as any,
        } : undefined,
    );

    const widgetTypes = useMemo(() => widgetTypesResponse?.data ?? [], [widgetTypesResponse]);
    const multipleWidgetTypes = useMemo(() => multipleWidgetTypesResponse?.data ?? [], [multipleWidgetTypesResponse]);

    // Check if parent's widget type has multiple:true
    const isControlledByParent = useMemo(() => {
        if (!parentMultipleInfo) return false;
        const parentWt = parentWidgetTypeResponse?.data?.[0];
        return parentWt?.multiple === true;
    }, [parentMultipleInfo, parentWidgetTypeResponse]);

    // Locked via context (items field edited directly — widgets managed from parent)
    const isLockedByContext = useContext(WidgetChooserLockedContext);
    const isLocked = isControlledByParent || isLockedByContext;

    // Combine both lists for the modal
    const allWidgetTypes = useMemo(() => {
        if (editingFieldType !== 'multiple') return widgetTypes;
        return [...widgetTypes, ...multipleWidgetTypes];
    }, [editingFieldType, widgetTypes, multipleWidgetTypes]);

    // Find the currently selected widget type label
    const selectedWidgetLabel = useMemo(() => {
        if (!value || typeof value !== 'object') return null;
        const widgetTypeHid = value.widgetType ? getHid(value.widgetType) : null;
        if (!widgetTypeHid) return null;
        const found = allWidgetTypes.find(wt => getHid(wt._hid) === widgetTypeHid);
        return found?.label ?? widgetTypeHid;
    }, [value, allWidgetTypes]);

    const currentWidgetTypeHid = value && typeof value === 'object' && value.widgetType
        ? getHid(value.widgetType)
        : null;

    const handleOpen = useCallback(() => {
        setOpen(true);
        // Load existing widget data into modal state
        if (value && typeof value === 'object' && value.widgetType) {
            const widgetTypeHid = getHid(value.widgetType);
            const found = allWidgetTypes.find(wt => getHid(wt._hid) === widgetTypeHid);
            if (found) {
                setSelection({
                    widgetType: found,
                    configuration: value.configuration ?? {},
                });
            } else {
                setSelection(null);
            }
        } else {
            setSelection(null);
        }
    }, [value, allWidgetTypes]);

    const handleClose = useCallback(() => {
        setOpen(false);
        setSelection(null);
    }, []);

    const handleSelectWidgetType = useCallback((wt: WidgetTypeEntry) => {
        const isSameAsCurrent = currentWidgetTypeHid === getHid(wt._hid);
        setSelection({
            widgetType: wt,
            configuration: isSameAsCurrent && value?.configuration
                ? value.configuration
                : wt.exampleConfiguration ?? {},
        });
    }, [currentWidgetTypeHid, value]);

    const handleConfigChange = useCallback((changedValues: IValues) => {
        setSelection(prev => prev ? { ...prev, configuration: changedValues } : prev);
    }, []);

    const configKey = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';

    const handleConfirm = useCallback(() => {
        if (!selection) {
            onChange(null);
            onBlur(null);
            if (effectiveFieldId) {
                designerDispatch({ type: 'WIDGET_REMOVE', key: `${effectiveFieldId}:${mode}` });
                designerDispatch({
                    type: 'FIELD_CONFIG_UPDATE',
                    id: effectiveFieldId,
                    configuration: { [configKey]: undefined },
                });
            }
        } else {
            const widgetValue = buildWidgetValue({
                existingHid: value?._hid ?? '',
                fieldName: fieldToEdit?.configuration?.name,
                fieldBundle: fieldToEdit?.configuration?.bundle,
                widgetTypeName: selection.widgetType.name,
                widgetTypeLabel: selection.widgetType.label,
                widgetTypeHid: selection.widgetType._hid,
                configuration: selection.configuration,
            });
            onChange(widgetValue);
            onBlur(widgetValue);
            if (effectiveFieldId) {
                designerDispatch({
                    type: 'WIDGET_SET',
                    key: `${effectiveFieldId}:${mode}`,
                    widget: widgetValue,
                });
                designerDispatch({
                    type: 'FIELD_CONFIG_UPDATE',
                    id: effectiveFieldId,
                    configuration: { [configKey]: widgetValue },
                });
            }
        }
        handleClose();
    }, [selection, value, onChange, onBlur, handleClose, effectiveFieldId, mode, designerDispatch, configKey]);

    const hasConfigSchema = selection?.widgetType.configurationSchema
        && Object.keys(selection.widgetType.configurationSchema).length > 0;

    const hasMultipleSection = editingFieldType === 'multiple' && multipleWidgetTypes.length > 0;

    if (isLocked) {
        return (
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{field.label}</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<LockIcon />}
                    disabled
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    <T>Widget of this field is managed by the multiple field</T>
                </Button>
            </Box>
        );
    }

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{field.label}</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<WidgetsIcon />}
                    onClick={handleOpen}
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    {selectedWidgetLabel ?? <T>Default</T>}
                </Button>
            </Box>

            <Dialog open={open} onClose={handleClose} maxWidth="md" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>{mode === 'input' ? 'Select Input Widget' : 'Select Display Widget'}</T>
                    <IconButton size="small" onClick={handleClose}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent>
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, minHeight: 400 }}>
                        {/* Left column: widget type list */}
                        <Box sx={{ borderRight: 1, borderColor: 'divider', pr: 2 }}>
                            <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>
                                <T>Available Widgets</T>
                            </Typography>

                            <List dense disablePadding>
                                {/* Default option */}
                                <ListItemButton
                                    selected={selection === null}
                                    onClick={() => setSelection(null)}
                                    sx={{ borderRadius: 1, mb: 0.5 }}
                                >
                                    <ListItemText
                                        primary={<T>Default</T>}
                                        secondary={<T>Use the system default widget for this field type</T>}
                                    />
                                    {!currentWidgetTypeHid && (
                                        <Chip label={<T>Active</T>} size="small" color="primary" variant="outlined" />
                                    )}
                                </ListItemButton>

                                <Divider sx={{ my: 1 }} />

                                {/* Regular widget types */}
                                {widgetTypes.map((wt) => {
                                    const wtHid = getHid(wt._hid);
                                    const isActive = currentWidgetTypeHid === wtHid;
                                    const isSelected = selection?.widgetType && getHid(selection.widgetType._hid) === wtHid;

                                    return (
                                        <ListItemButton
                                            key={wtHid}
                                            selected={!!isSelected}
                                            onClick={() => handleSelectWidgetType(wt)}
                                            sx={{ borderRadius: 1, mb: 0.5 }}
                                        >
                                            <ListItemText
                                                primary={wt.label}
                                                secondary={wt.description}
                                            />
                                            {isActive && (
                                                <CheckIcon color="primary" fontSize="small" />
                                            )}
                                        </ListItemButton>
                                    );
                                })}

                                {/* Combined multiple widget types */}
                                {hasMultipleSection && (
                                    <>
                                        <Divider sx={{ my: 1 }} />
                                        <ListSubheader disableGutters disableSticky sx={{ bgcolor: 'transparent', lineHeight: '24px', mb: 0.5 }}>
                                            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                                                <T>Combined Widgets (controls items too)</T>
                                            </Typography>
                                        </ListSubheader>
                                        {multipleWidgetTypes.map((wt) => {
                                            const wtHid = getHid(wt._hid);
                                            const isActive = currentWidgetTypeHid === wtHid;
                                            const isSelected = selection?.widgetType && getHid(selection.widgetType._hid) === wtHid;

                                            return (
                                                <ListItemButton
                                                    key={wtHid}
                                                    selected={!!isSelected}
                                                    onClick={() => handleSelectWidgetType(wt)}
                                                    sx={{ borderRadius: 1, mb: 0.5 }}
                                                >
                                                    <ListItemText
                                                        primary={wt.label}
                                                        secondary={wt.description}
                                                    />
                                                    {isActive && (
                                                        <CheckIcon color="primary" fontSize="small" />
                                                    )}
                                                </ListItemButton>
                                            );
                                        })}
                                    </>
                                )}

                                {widgetTypes.length === 0 && multipleWidgetTypes.length === 0 && (
                                    <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
                                        <T>No widgets available for this field type.</T>
                                    </Typography>
                                )}
                            </List>
                        </Box>

                        {/* Right column: preview + settings form */}
                        <Box sx={{ pl: 1 }}>
                            {selection ? (
                                <>
                                    <Typography variant="subtitle2" sx={{ mb: 1 }}>
                                        {selection.widgetType.label}
                                    </Typography>
                                    {selection.widgetType.description && (
                                        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
                                            {selection.widgetType.description}
                                        </Typography>
                                    )}

                                    <Divider sx={{ my: 2 }} />

                                    {/* Widget preview */}
                                    <Typography variant="caption" sx={{ color: 'text.secondary', textTransform: 'uppercase', fontWeight: 600, display: 'block', mb: 1 }}>
                                        <T>Preview</T>
                                    </Typography>
                                    <Box sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', mb: 2 }}>
                                        <WidgetPreview
                                            widgetType={selection.widgetType}
                                            fieldToEdit={fieldToEdit?.configuration}
                                            itemsConfiguration={itemsInfo?.configuration}
                                            configuration={selection.configuration}
                                            initialPreviewValue={previewValueFromContext}
                                        />
                                    </Box>

                                    {/* Widget configuration form */}
                                    {hasConfigSchema && (
                                        <>
                                            <Typography variant="caption" sx={{ color: 'text.secondary', textTransform: 'uppercase', fontWeight: 600, display: 'block', mb: 1 }}>
                                                <T>Widget Settings</T>
                                            </Typography>
                                            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', p: 2 }}>
                                                <Form
                                                    key={getHid(selection.widgetType._hid)}
                                                    hid="widgetConfig"
                                                    name="widgetConfig"
                                                    schema={selection.widgetType.configurationSchema!}
                                                    values={selection.configuration}
                                                    actionRef={configActionRef}
                                                    onChange={handleConfigChange}
                                                />
                                            </Box>
                                        </>
                                    )}
                                </>
                            ) : (
                                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'text.secondary' }}>
                                    <WidgetsIcon sx={{ fontSize: 48, opacity: 0.3, mb: 1 }} />
                                    <Typography variant="body2">
                                        <T>Select a widget to see its preview and settings</T>
                                    </Typography>
                                </Box>
                            )}
                        </Box>
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={handleClose}>
                        <T>Cancel</T>
                    </Button>
                    <Button variant="contained" onClick={handleConfirm}>
                        <T>Select</T>
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}

// ── Exported Overrides ──────────────────────────────────────────────

export function InputWidgetChooser(props: IFieldsInputWidgetProps<any>) {
    return <WidgetChooserBase {...props} mode="input" />;
}

export function DisplayWidgetChooser(props: IFieldsInputWidgetProps<any>) {
    return <WidgetChooserBase {...props} mode="display" />;
}
