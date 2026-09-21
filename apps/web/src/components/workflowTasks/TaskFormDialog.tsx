import React from "react";
import { useAtom, useAtomValue } from "jotai";
import type { IWorkflowTaskButton, WorkflowTaskDialogSize } from "herp-types";
import { WORKFLOW_TASK_SUBMIT_KEY, workflowTaskButtons, workflowTaskDialogSize } from "herp-types";
import type { DialogProps } from "@mui/material";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Icon, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import type { FormActionRef } from "../forms/FormAction";
import Form from "../forms/Form";
import T from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { submitWorkflowTask } from "./workflowTasksApi";
import { workflowTaskFormConfig } from "./workflowTaskForm";

// Stable component (module scope, see Form's memo note): presence chips of
// everyone currently in the task form, rendered above the fields.
const CollaboratorsWrapper = ({ children }: { children: React.ReactElement }) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>{children}</Box>
);

const BUTTON_COLORS = ["primary", "secondary", "error", "warning", "success", "info"] as const;
type ButtonColor = typeof BUTTON_COLORS[number];

function buttonColor(button: IWorkflowTaskButton): ButtonColor {
    return BUTTON_COLORS.includes(button.color as ButtonColor) ? button.color as ButtonColor : "primary";
}

/** The node's size step as MUI dialog widths. `full` drops the breakpoint cap —
 *  MUI still keeps its margin to the viewport, so no step outgrows a screen. */
const DIALOG_WIDTHS: Record<WorkflowTaskDialogSize, DialogProps["maxWidth"]> = {
    small: "sm",
    medium: "md",
    large: "lg",
    full: false,
};

function errorMessage(error: unknown): string {
    const response = (error as { response?: { data?: { error?: string; message?: string } } }).response;
    return response?.data?.error
        ?? response?.data?.message
        ?? (error instanceof Error ? error.message : String(error));
}

/**
 * Fill-in dialog for the active workflow task. The form renders from the
 * task's stored blob (schema + designer layout, no registered configuration
 * involved) and joins a per-task form collaboration room, so assignees see
 * who else is currently in the form. The dialog actions come from the
 * task's configured button list: submitting buttons validate + deliver the
 * form values (via the form's imperative save), dismiss buttons complete
 * the task without values — either way the job wakes on the button's
 * branch and the task leaves everyone's inbox through the task event
 * signal.
 */
export default function TaskFormDialog() {
    const [task, setTask] = useAtom(activeWorkflowTaskAtom);
    const tasks = useAtomValue(workflowTasksAtom);
    const [error, setError] = React.useState<string | undefined>(undefined);
    const actionRef = React.useRef<FormActionRef | null>(null);
    // The button whose press triggered the imperative form save — read by
    // the form's onSubmit to deliver the right key.
    const pressedRef = React.useRef<string>(WORKFLOW_TASK_SUBMIT_KEY);

    const config = React.useMemo(
        () => (task ? workflowTaskFormConfig(task.formSchema) : undefined),
        [task],
    );
    const buttons = React.useMemo(() => workflowTaskButtons(task?.buttons), [task]);

    if (!task) return null;
    const taskHid = String(task._hid);
    // Another role member may complete the task while the dialog is open —
    // the event-driven refetch removes it from the open list.
    const stillOpen = tasks.some((entry) => String(entry._hid) === taskHid);
    const close = () => {
        setTask(undefined);
        setError(undefined);
    };

    const complete = async (button: IWorkflowTaskButton, values: Record<string, unknown>) => {
        try {
            await submitWorkflowTask(taskHid, values, button.key);
            close();
        } catch (submitError) {
            setError(errorMessage(submitError));
        }
    };

    const press = (button: IWorkflowTaskButton) => {
        if (button.submit !== false) {
            // Validate + collect through the form (imperative save) — its
            // onSubmit delivers with the pressed key.
            pressedRef.current = button.key;
            actionRef.current?.saved();
            return;
        }
        // Dismiss: complete without values, no validation.
        void complete(button, {});
    };

    return (
        <Dialog open fullWidth maxWidth={DIALOG_WIDTHS[workflowTaskDialogSize(task.dialogSize)]} onClose={close}>
            <DialogTitle sx={{ pr: 6 }}>
                {task.title}
                <IconButton onClick={close} sx={{ position: "absolute", right: 8, top: 8 }} size="small">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent>
                {task.description && (
                    <Typography color="text.secondary" sx={{ mb: 1 }}>{task.description}</Typography>
                )}
                {task.due && (
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
                        <T>Due</T>: {new Date(task.due).toLocaleString()}
                    </Typography>
                )}
                {!stillOpen && (
                    <Alert severity="info" sx={{ my: 1 }}>
                        <T>This task has already been completed or withdrawn</T>
                    </Alert>
                )}
                {error && <Alert severity="error" sx={{ my: 1 }}>{error}</Alert>}
                {stillOpen && !config && (
                    <Alert severity="error" sx={{ my: 1 }}>
                        <T>The task form cannot be rendered</T>
                    </Alert>
                )}
                {stillOpen && config && (
                    <Form
                        key={taskHid}
                        hid={taskHid}
                        name="workflowTask"
                        schema={config.schema}
                        layouts={config.layouts}
                        values={task.initialValues ? { _hid: "", ...task.initialValues } : undefined}
                        collaborationId={taskHid}
                        formCollaborationEditorsWrapper={CollaboratorsWrapper}
                        publishContext={false}
                        actionRef={actionRef}
                        onSubmit={async (values) => {
                            const key = pressedRef.current;
                            const button = buttons.find((entry) => entry.key === key)
                                ?? { key: WORKFLOW_TASK_SUBMIT_KEY, submit: true };
                            await complete(button, values as Record<string, unknown>);
                        }}
                    />
                )}
            </DialogContent>
            {stillOpen && config && (
                <DialogActions>
                    {buttons.map((button) => (
                        <Button
                            key={button.key}
                            color={buttonColor(button)}
                            variant={button.key === WORKFLOW_TASK_SUBMIT_KEY ? "contained" : "outlined"}
                            startIcon={button.icon ? <Icon fontSize="small">{button.icon}</Icon> : undefined}
                            onClick={() => press(button)}
                        >
                            {button.label
                                ? button.label
                                : button.key === WORKFLOW_TASK_SUBMIT_KEY ? <T>Save</T> : button.key}
                        </Button>
                    ))}
                </DialogActions>
            )}
        </Dialog>
    );
}
