import React from "react";
import { useAtom, useAtomValue } from "jotai";
import type { WorkflowTaskDialogSize } from "herp-types";
import { workflowTaskButtons, workflowTaskDialogSize } from "herp-types";
import type { DialogProps } from "@mui/material";
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import Form from "../forms/Form";
import T from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { workflowTaskFormConfig } from "./workflowTaskForm";
import useWorkflowTaskSubmit from "./useWorkflowTaskSubmit";
import WorkflowTaskButton from "./WorkflowTaskButton";

/**
 * @file Desktop dialog of an open workflow user task: renders the task's form with its configured
 * buttons and submits through useWorkflowTaskSubmit.
 */

// Stable component (module scope, see Form's memo note): presence chips of
// everyone currently in the task form, rendered above the fields.
const CollaboratorsWrapper = ({ children }: { children: React.ReactElement }) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>{children}</Box>
);

/** The node's size step as MUI dialog widths. `full` drops the breakpoint cap —
 *  MUI still keeps its margin to the viewport, so no step outgrows a screen. */
const DIALOG_WIDTHS: Record<WorkflowTaskDialogSize, DialogProps["maxWidth"]> = {
    small: "sm",
    medium: "md",
    large: "lg",
    full: false,
};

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

    const config = React.useMemo(
        () => (task ? workflowTaskFormConfig(task.formSchema) : undefined),
        [task],
    );
    const buttons = React.useMemo(() => workflowTaskButtons(task?.buttons), [task]);
    const taskHid = task ? String(task._hid) : undefined;

    const { actionRef, onSubmit, press, reset, busy, error } = useWorkflowTaskSubmit({
        taskHid,
        buttons,
        onSuccess: () => setTask(undefined),
    });

    const close = React.useCallback(() => {
        setTask(undefined);
        reset();
    }, [setTask, reset]);

    if (!task || !taskHid) return null;
    // Another role member may complete the task while the dialog is open —
    // the event-driven refetch removes it from the open list.
    const stillOpen = tasks.some((entry) => String(entry._hid) === taskHid);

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
                        onSubmit={onSubmit}
                    />
                )}
            </DialogContent>
            {stillOpen && config && (
                <DialogActions>
                    {buttons.map((button) => (
                        <WorkflowTaskButton key={button.key} button={button} onPress={press} disabled={busy} />
                    ))}
                </DialogActions>
            )}
        </Dialog>
    );
}
