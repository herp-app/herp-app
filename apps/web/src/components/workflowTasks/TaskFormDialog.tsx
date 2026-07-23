import React from "react";
import { useAtom, useAtomValue } from "jotai";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import Form from "../forms/Form";
import T from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { abortWorkflowTask, submitWorkflowTask } from "./workflowTasksApi";
import { workflowTaskFormConfig } from "./workflowTaskForm";

// Stable component (module scope, see Form's memo note): presence chips of
// everyone currently in the task form, rendered above the fields.
const CollaboratorsWrapper = ({ children }: { children: React.ReactElement }) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>{children}</Box>
);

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
 * who else is currently in the form. Submitting wakes the waiting job; the
 * task then leaves everyone's inbox through the task event signal.
 */
export default function TaskFormDialog() {
    const [task, setTask] = useAtom(activeWorkflowTaskAtom);
    const tasks = useAtomValue(workflowTasksAtom);
    const [error, setError] = React.useState<string | undefined>(undefined);

    const config = React.useMemo(
        () => (task ? workflowTaskFormConfig(task.formSchema) : undefined),
        [task],
    );

    if (!task) return null;
    const taskHid = String(task._hid);
    // Another role member may complete the task while the dialog is open —
    // the event-driven refetch removes it from the open list.
    const stillOpen = tasks.some((entry) => String(entry._hid) === taskHid);
    const close = () => {
        setTask(undefined);
        setError(undefined);
    };

    return (
        <Dialog open fullWidth maxWidth="sm" onClose={close}>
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
                        onSubmit={async (values) => {
                            try {
                                await submitWorkflowTask(taskHid, values as Record<string, unknown>);
                                close();
                            } catch (submitError) {
                                setError(errorMessage(submitError));
                            }
                        }}
                    />
                )}
            </DialogContent>
            {stillOpen && task.allowCancel === true && (
                <DialogActions>
                    {/* Aborts the WAITING WORKFLOW (job ends cancelled), not
                        just the dialog — offered only when the node opted in. */}
                    <Button
                        color="error"
                        onClick={async () => {
                            try {
                                await abortWorkflowTask(taskHid);
                                close();
                            } catch (abortError) {
                                setError(errorMessage(abortError));
                            }
                        }}
                    >
                        <T>Abort workflow</T>
                    </Button>
                </DialogActions>
            )}
        </Dialog>
    );
}
