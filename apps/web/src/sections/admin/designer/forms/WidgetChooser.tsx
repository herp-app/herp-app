import type { IFieldsInputWidgetProps, IFieldMultiple, ISchema, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, List, ListItemButton, ListItemText, ListSubheader, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import WidgetsIcon from '@mui/icons-material/Widgets';
import CheckIcon from '@mui/icons-material/Check';
import LockIcon from '@mui/icons-material/Lock';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import useContent from '../../../../utils/useContent';
import { getHid } from '../../../../utils/helper';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import { getInputWidgetById } from '../../../../components/fields/inputWidgets';
import { getDisplayWidgetById } from '../../../../components/fields/displayWidgets';
import Form from '../../../../components/forms/Form';

interface WidgetTypeEntry {
    _hid: string;
    name: string;
    label: string;
    description?: string;
    widgetType: 'input' | 'display';
    forFieldsOf: string;
    multiple?: boolean;
    configurationSchema?: ISchema;
    exampleConfiguration?: IValues;
}

type WidgetChooserMode = 'input' | 'display';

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
    const { editFieldById, elements, subSlotAssignments, widgets } = useFormDesignerState();
    const designerDispatch = useFormDesignerDispatch();
    const fieldToEdit = elements.find(e => e.id === editFieldById);
    const editingFieldType = fieldToEdit?.configuration?.fieldType;

    // For multiple fields: find the items child's field type
    const itemsFieldType = useMemo(() => {
        if (editingFieldType !== 'multiple' || !fieldToEdit) return undefined;
        const fieldHid = fieldToEdit.configuration._hid.toString();
        const itemsSlot = subSlotAssignments[fieldHid]?.['items'];
        const itemsId = itemsSlot?.[0];
        const itemsElement = itemsId ? elements.find(e => e.id === itemsId) : undefined;
        return itemsElement?.configuration?.fieldType;
    }, [editingFieldType, fieldToEdit, subSlotAssignments, elements]);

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

    // If controlled by parent multiple's widget, show disabled state
    if (isControlledByParent) {
        return (
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{field.label}</T>
                </Typography>
                <Box sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    p: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                    bgcolor: 'action.disabledBackground',
                }}>
                    <LockIcon fontSize="small" sx={{ color: 'text.disabled' }} />
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        <T>Widget is controlled by the multiple field</T>
                    </Typography>
                </Box>
            </Box>
        );
    }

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
        // When switching widget type, preserve config only if same type as current value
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

    const handleConfirm = useCallback(() => {
        if (!selection) {
            // "Default" selected — clear widget
            onChange(null);
            onBlur(null);
            // Remove widget from context
            if (editFieldById) {
                designerDispatch({ type: 'WIDGET_REMOVE', key: `${editFieldById}:${mode}` });
            }
        } else {
            const widgetValue = {
                _hid: value?._hid ?? '',
                type: 'fieldWidget' as const,
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                name: selection.widgetType.name,
                label: selection.widgetType.label,
                widgetType: selection.widgetType._hid,
                configuration: selection.configuration ?? {},
            };
            onChange(widgetValue);
            onBlur(widgetValue);
            // Store full widget in context for canvas rendering
            if (editFieldById) {
                designerDispatch({
                    type: 'WIDGET_SET',
                    key: `${editFieldById}:${mode}`,
                    widget: widgetValue,
                });
            }
        }
        handleClose();
    }, [selection, value, onChange, onBlur, handleClose, editFieldById, mode, designerDispatch]);

    const hasConfigSchema = selection?.widgetType.configurationSchema
        && Object.keys(selection.widgetType.configurationSchema).length > 0;

    const hasMultipleSection = editingFieldType === 'multiple' && multipleWidgetTypes.length > 0;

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

                                {/* Regular widget types (for the field itself) */}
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

                                {/* Multiple:true widget types (combined widgets that control both multiple + items) */}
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
                                            configuration={selection.configuration}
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

// ── Error Boundary for Preview ──────────────────────────────────────

class PreviewErrorBoundary extends React.Component<
    { children: React.ReactNode; resetKey: string },
    { error: string | null }
> {
    state = { error: null as string | null };

    static getDerivedStateFromError(error: Error) {
        return { error: error.message };
    }

    componentDidUpdate(prevProps: { resetKey: string }) {
        if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
            this.setState({ error: null });
        }
    }

    render() {
        if (this.state.error) {
            return (
                <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                    Preview not available — widget requires configuration
                </Typography>
            );
        }
        return this.props.children;
    }
}

// ── Widget Preview ──────────────────────────────────────────────────

function WidgetPreview({ widgetType, fieldToEdit, configuration }: {
    widgetType: WidgetTypeEntry;
    fieldToEdit?: IValues;
    configuration: IValues;
}) {
    const [previewValue, setPreviewValue] = useState<unknown>(null);

    // Use exampleConfiguration as fallback when configuration is empty
    const effectiveConfiguration = useMemo(() => {
        if (configuration && Object.keys(configuration).length > 0) return configuration;
        return widgetType.exampleConfiguration ?? {};
    }, [configuration, widgetType.exampleConfiguration]);

    const mockField = useMemo(() => {
        if (fieldToEdit) {
            return { ...fieldToEdit };
        }
        return {
            _hid: 'preview',
            type: 'field' as const,
            bundle: '',
            name: 'preview',
            fieldType: 'string' as const,
            label: 'Preview Field',
            description: '',
            optional: true,
        };
    }, [fieldToEdit]);

    const mockWidget = useMemo(() => ({
        _hid: 'preview-widget',
        type: 'fieldWidget' as const,
        bundle: '',
        name: widgetType.name,
        label: widgetType.label,
        widgetType: widgetType._hid,
        configuration: effectiveConfiguration,
    }), [effectiveConfiguration, widgetType]);

    const WidgetComponent = useMemo(() => {
        if (widgetType.widgetType === 'input') {
            return getInputWidgetById(getHid(widgetType._hid));
        } else {
            return getDisplayWidgetById(getHid(widgetType._hid));
        }
    }, [widgetType]);

    if (!WidgetComponent) {
        return (
            <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                <T>Preview not available</T>
            </Typography>
        );
    }

    const resetKey = getHid(widgetType._hid) + JSON.stringify(configuration);

    return (
        <PreviewErrorBoundary resetKey={resetKey}>
            <WidgetComponent
                id="preview"
                field={mockField}
                value={previewValue}
                initialValue={null}
                path={['preview']}
                onChange={setPreviewValue}
                onBlur={() => {}}
                onFocus={() => {}}
                formConfiguration={{ mode: 'create' }}
                widget={mockWidget}
            />
        </PreviewErrorBoundary>
    );
}

// ── Exported Overrides ──────────────────────────────────────────────

export function InputWidgetChooser(props: IFieldsInputWidgetProps<any>) {
    return <WidgetChooserBase {...props} mode="input" />;
}

export function DisplayWidgetChooser(props: IFieldsInputWidgetProps<any>) {
    return <WidgetChooserBase {...props} mode="display" />;
}
