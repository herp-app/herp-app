import type { IFieldsInputWidgetProps, IWorkflowTaskButton } from 'herp-types';
import { WORKFLOW_TASK_SUBMIT_KEY, workflowTaskButtons } from 'herp-types';
import { useCallback, useMemo } from 'react';
import { Box, IconButton, MenuItem, Paper, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import Icon from '@mui/material/Icon';
import FieldUnknownDefault from '../../../../../components/fields/inputWidgets/unknown/FieldUnknownDefault';
import T, { useT } from '../../../../../components/translation/Translation';
import { SortableList } from '../../_shared/SortableList';
import { useNodeEdit } from './NodeEditContext';
import { nodeTypeBehavior } from '../nodeTypeBehaviors';

/** MUI palette colors a task button may use. */
const BUTTON_COLORS = ['primary', 'secondary', 'error', 'warning', 'success', 'info'] as const;

/** Next free stable key (`btn<n>`) — keys name the node's output branches,
 *  so they never change once assigned; only the label is editable. */
function nextButtonKey(buttons: IWorkflowTaskButton[]): string {
    let index = 1;
    while (buttons.some((button) => button.key === `btn${index}`)) index++;
    return `btn${index}`;
}

/**
 * Dialog-button editor of the Ask-user-input node (`config.buttons`): a
 * sortable list (drag order = dialog order) where the STANDARD submit button
 * participates like the custom rows — reorderable and stylable, but not
 * removable and always submitting. Every custom button carries its own
 * branch handle on the canvas (branch = stable auto key); the submit toggle
 * decides whether pressing it validates + submits the form values or
 * completes the task without them (e.g. a decline button wired to an End
 * node). Falls back to the raw editor on foreign node types.
 */
function WorkflowTaskButtonsWidget(props: IFieldsInputWidgetProps<unknown>) {
    const t = useT();
    const { value, onChange, path } = props;
    const nodeEdit = useNodeEdit();
    const isAskNode = nodeTypeBehavior(nodeEdit?.nodeTypeId).userForm === true;

    // Effective list: shared normalization (invalid entries dropped, the
    // standard submit button ensured) — what the runtime will use.
    const buttons = useMemo(() => workflowTaskButtons(value), [value]);

    const emit = useCallback((next: IWorkflowTaskButton[]) => {
        onChange(next, path);
    }, [onChange, path]);

    const patchButton = useCallback((key: string, patch: Partial<IWorkflowTaskButton>) => {
        emit(buttons.map((button) => (button.key === key ? { ...button, ...patch } : button)));
    }, [buttons, emit]);

    if (!isAskNode) {
        return <FieldUnknownDefault {...props} />;
    }

    return <Box sx={{ mt: 1 }}>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>
            <T>Dialog buttons</T>
        </Typography>
        <SortableList
            items={buttons}
            getId={(button) => button.key}
            onReorder={emit}
            renderItem={(button, _index, dragHandleProps, rowProps) => {
                const isSubmitBuiltin = button.key === WORKFLOW_TASK_SUBMIT_KEY;
                return (
                    <Paper
                        ref={rowProps.ref}
                        style={rowProps.style}
                        variant="outlined"
                        sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, mb: 0.5, opacity: rowProps.isDragging ? 0.6 : 1 }}
                    >
                        <Box {...dragHandleProps} sx={{ display: 'flex', cursor: 'grab', color: 'text.secondary' }}>
                            <DragIndicatorIcon fontSize="small" />
                        </Box>
                        <TextField
                            size="small"
                            label={t('Label')}
                            placeholder={isSubmitBuiltin ? t('Save') : button.key}
                            defaultValue={button.label ?? ''}
                            onChange={(event) => patchButton(button.key, { label: event.target.value })}
                            sx={{ flex: 1, minWidth: 90 }}
                        />
                        <TextField
                            size="small"
                            label={t('Icon')}
                            defaultValue={button.icon ?? ''}
                            onChange={(event) => patchButton(button.key, { icon: event.target.value })}
                            InputProps={{
                                endAdornment: button.icon ? <Icon fontSize="small">{button.icon}</Icon> : undefined,
                            }}
                            sx={{ width: 110 }}
                        />
                        <TextField
                            size="small"
                            select
                            label={t('Color')}
                            value={button.color ?? 'primary'}
                            onChange={(event) => patchButton(button.key, { color: event.target.value })}
                            sx={{ width: 120 }}
                        >
                            {BUTTON_COLORS.map((color) => (
                                <MenuItem key={color} value={color}>{color}</MenuItem>
                            ))}
                        </TextField>
                        <Tooltip title={isSubmitBuiltin
                            ? t('The standard button always submits the form values')
                            : t('On: validate and submit the form values. Off: complete the task without them (e.g. decline)')}
                        >
                            <span>
                                <Switch
                                    size="small"
                                    checked={button.submit !== false}
                                    disabled={isSubmitBuiltin}
                                    onChange={(event) => patchButton(button.key, { submit: event.target.checked })}
                                />
                            </span>
                        </Tooltip>
                        {isSubmitBuiltin
                            ? <Typography variant="caption" color="text.secondary" sx={{ width: 56 }}><T>standard</T></Typography>
                            : (
                                <Tooltip title={`${t('Branch')}: ${button.key}`}>
                                    <IconButton
                                        size="small"
                                        aria-label="Remove button"
                                        onClick={() => emit(buttons.filter((entry) => entry.key !== button.key))}
                                    >
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                    </Paper>
                );
            }}
        />
        <IconButton
            size="small"
            aria-label="Add button"
            onClick={() => emit([...buttons, { key: nextButtonKey(buttons), submit: true }])}
        >
            <AddIcon fontSize="small" />
        </IconButton>
    </Box>;
}

// The widget manages the whole buttons array itself — a Static/Dynamic
// toggle around it would stringify the list.
WorkflowTaskButtonsWidget.hasDataInput = true;

export default WorkflowTaskButtonsWidget;
