import React from "react";
import { useAtom, useAtomValue } from "jotai";
import type { WorkflowTaskDialogSize } from "herp-types";
import { workflowTaskAcknowledgeButtons, workflowTaskButtons, workflowTaskDialogSize, workflowTaskDisplayTarget, workflowTaskKind } from "herp-types";
import type { DialogProps } from "@mui/material";
import { Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import Form from "../forms/Form";
import T from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { workflowTaskFormConfig } from "./workflowTaskForm";
import useWorkflowTaskSubmit from "./useWorkflowTaskSubmit";
import WorkflowTaskButton from "./WorkflowTaskButton";
import TaskDisplayBody from "./TaskDisplayBody";
import useAutofocusFirstField from "./useAutofocusFirstField";

/**
 * @file Desktop dialog of an open workflow user task: renders the task's form (`form` task) or
 * its record read-only through a display (`display` task) with its configured buttons, and
 * submits / acknowledges through useWorkflowTaskSubmit. A form task opens with the caret in its
 * first field (keyboard-wedge scanners type straight into it, e.g. a Scan code task's code).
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
 * A `display` task shows its record through a display instead of a form; only its acknowledge
 * buttons complete it — closing (X, Escape, backdrop) leaves the task open in the inbox.
 */
export default function TaskFormDialog() {
    const [task, setTask] = useAtom(activeWorkflowTaskAtom);
    const tasks = useAtomValue(workflowTasksAtom);

    const isDisplay = workflowTaskKind(task?.kind) === "display";
    const config = React.useMemo(
        () => (task && workflowTaskKind(task.kind) === "form" ? workflowTaskFormConfig(task.formSchema) : undefined),
        [task],
    );
    const displayTarget = React.useMemo(
        () => (task && workflowTaskKind(task.kind) === "display" ? workflowTaskDisplayTarget(task.displayTarget) : undefined),
        [task],
    );
    const buttons = React.useMemo(
        () => (workflowTaskKind(task?.kind) === "display" ? workflowTaskAcknowledgeButtons(task?.buttons) : workflowTaskButtons(task?.buttons)),
        [task],
    );
    const taskHid = task ? String(task._hid) : undefined;

    const { actionRef, onSubmit, press, reset, busy, error } = useWorkflowTaskSubmit({
        taskHid,
        buttons,
        withoutForm: isDisplay,
        onSuccess: () => setTask(undefined),
    });

    const close = React.useCallback(() => {
        setTask(undefined);
        reset();
    }, [setTask, reset]);

    // Another role member may complete the task while the dialog is open —
    // the event-driven refetch removes it from the open list.
    const stillOpen = taskHid !== undefined && tasks.some((entry) => String(entry._hid) === taskHid);

    // Callback ref: the dialog content mounts inside a portal after this component's first commit.
    const [contentElement, setContentElement] = React.useState<HTMLElement | null>(null);
    useAutofocusFirstField(contentElement, stillOpen && Boolean(config), taskHid);

    if (!task || !taskHid) return null;

    return (
        <Dialog open fullWidth maxWidth={DIALOG_WIDTHS[workflowTaskDialogSize(task.dialogSize)]} onClose={close}>
            <DialogTitle sx={{ pr: 6 }}>
                {task.title}
                <IconButton onClick={close} sx={{ position: "absolute", right: 8, top: 8 }} size="small">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent ref={setContentElement}>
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
                {stillOpen && !isDisplay && !config && (
                    <Alert severity="error" sx={{ my: 1 }}>
                        <T>The task form cannot be rendered</T>
                    </Alert>
                )}
                {stillOpen && isDisplay && !displayTarget && (
                    <Alert severity="error" sx={{ my: 1 }}>
                        <T>The task names no record to show</T>
                    </Alert>
                )}
                {stillOpen && displayTarget && (
                    <TaskDisplayBody key={taskHid} contentHid={displayTarget.contentId} displayHid={displayTarget.display} />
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
            {stillOpen && (config || displayTarget) && (
                <DialogActions>
                    {buttons.map((button) => (
                        <WorkflowTaskButton key={button.key} button={button} onPress={press} disabled={busy} />
                    ))}
                </DialogActions>
            )}
        </Dialog>
    );
}
