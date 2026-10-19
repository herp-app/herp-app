import type { IWorkflowTaskButton, IWorkflowTaskWire } from "herp-types";
import type { FormCloseRef } from "../../components/forms/formHelper/FormWindowCloseHandler";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { workflowTaskButtons } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import Form from "../../components/forms/Form";
import T from "../../components/translation/Translation";
import { workflowTaskFormConfig } from "../../components/workflowTasks/workflowTaskForm";
import useWorkflowTaskSubmit from "../../components/workflowTasks/useWorkflowTaskSubmit";
import WorkflowTaskButton from "../../components/workflowTasks/WorkflowTaskButton";
import useSystemEvents from "../../utils/socket/useSystemEvents";

/**
 * @file Mobile task screen: one workflow user task with its form, live collaboration and
 * configured buttons; submits through useWorkflowTaskSubmit, reports `submitted` to the shell and
 * keeps the form mounted when only a background refetch fails.
 */

// Stable component (module scope, see Form's memo note): presence chips of everyone currently in
// the task form, rendered above the fields.
const CollaboratorsWrapper = ({ children }: { children: React.ReactElement }) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 1 }}>{children}</Box>
);

/** The task route answers 404 to non-assignees and for unknown tasks — no point retrying. */
function retryUnlessNotFound(failureCount: number, error: unknown): boolean {
    if (Axios.isAxiosError(error) && error.response && error.response.status < 500) return false;
    return failureCount < 2;
}

/** The task is gone for this user (unknown, reassigned, no access) — not a transient failure. */
function isTaskGone(error: unknown): boolean {
    const status = Axios.isAxiosError(error) ? error.response?.status : undefined;
    return status === 403 || status === 404;
}

type Props = {
    taskHid: string;
    /** The form's unsaved-changes guard, used by the shell's `back`. */
    closeRef: React.Ref<FormCloseRef>;
    /** The screen has settled (task loaded or failed) — with the title to show natively. */
    onLoaded: (title?: string) => void;
    /** The task was completed with this button. */
    onSubmitted: (button: IWorkflowTaskButton) => void;
    /** The user leaves the screen (task no longer open). */
    onClose: () => void;
};

/**
 * A workflow task's fill-in form as a full screen: header, the task form (same collaboration
 * room as the desktop dialog), and the task's buttons in normal flow below it. A validation
 * failure scrolls to the first invalid field; a save blocked by something the form does not show
 * is reported inline.
 */
export default function TaskScreen({ taskHid, closeRef, onLoaded, onSubmitted, onClose }: Props) {
    const queryKey = useMemo(() => [`/workflows/tasks/${taskHid}`], [taskHid]);
    const { data: task, error, refetch } = useQuery<IWorkflowTaskWire>({ queryKey, retry: retryUnlessNotFound });
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [completedWith, setCompletedWith] = useState<IWorkflowTaskButton | undefined>(undefined);

    // Completed, withdrawn or picked up by someone else: the task event carries its hid.
    useSystemEvents(["workflowTask"], [], (event) => {
        if (String(event.payload?.content ?? "") === taskHid) void refetch();
    });

    const config = useMemo(() => (task ? workflowTaskFormConfig(task.formSchema) : undefined), [task]);
    const buttons = useMemo(() => workflowTaskButtons(task?.buttons), [task]);
    const values = useMemo(() => (task?.initialValues ? { _hid: "", ...task.initialValues } : undefined), [task]);

    const onSuccess = useCallback((button: IWorkflowTaskButton) => {
        setCompletedWith(button);
        onSubmitted(button);
    }, [onSubmitted]);

    const onInvalid = useCallback((field: HTMLElement) => {
        field.scrollIntoView({ behavior: "smooth", block: "center" });
        field.focus({ preventScroll: true });
    }, []);

    const { actionRef, onSubmit, press, busy, error: submitError, blocked } = useWorkflowTaskSubmit({
        taskHid: task ? taskHid : undefined,
        buttons,
        onSuccess,
        onInvalid,
        containerRef,
    });

    const title = task?.title;
    const settled = Boolean(task) || Boolean(error);
    useEffect(() => {
        if (settled) onLoaded(title);
    }, [settled, title, onLoaded]);

    // A failed background refetch (resume with a stale token, server restart, network) keeps the
    // cached task: the mounted form and its unsaved values stay; only a definite 403/404 or a
    // failed first load ends the screen.
    if (error && (!task || isTaskGone(error))) {
        return (
            <ScreenFrame>
                <Alert severity="warning" variant="outlined">
                    <T>This task is not available to you.</T>
                </Alert>
                <CloseButton onClose={onClose} />
            </ScreenFrame>
        );
    }
    if (!task) {
        return (
            <ScreenFrame>
                <CircularProgress sx={{ display: "block", mx: "auto", mt: 6 }} />
            </ScreenFrame>
        );
    }

    const stillOpen = task.status === "open" && !completedWith;

    return (
        <ScreenFrame containerRef={containerRef}>
            <Box sx={{ mb: 2 }}>
                <Typography variant="h6" component="h1">{task.title}</Typography>
                {task.description && (
                    <Typography color="text.secondary" sx={{ mt: 0.5 }}>{task.description}</Typography>
                )}
                {task.due && (
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
                        <T>Due</T>: {new Date(task.due).toLocaleString()}
                    </Typography>
                )}
            </Box>

            {completedWith && (
                <Alert severity="success" sx={{ mb: 2 }}><T>The task has been completed.</T></Alert>
            )}
            {!stillOpen && !completedWith && (
                <Alert severity="info" sx={{ mb: 2 }}><T>This task has already been completed or withdrawn</T></Alert>
            )}
            {Boolean(error) && (
                <Alert severity="warning" sx={{ mb: 2 }}><T>The task could not be refreshed.</T></Alert>
            )}
            {submitError && <Alert severity="error" sx={{ mb: 2 }}>{submitError}</Alert>}
            {blocked && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    <T>The form cannot be saved because of a value this form does not show.</T>
                </Alert>
            )}
            {stillOpen && !config && (
                <Alert severity="error" sx={{ mb: 2 }}><T>The task form cannot be rendered</T></Alert>
            )}

            {stillOpen && config && (
                <Box sx={{ flex: 1 }}>
                    <Form
                        key={taskHid}
                        hid={taskHid}
                        name="workflowTask"
                        schema={config.schema}
                        layouts={config.layouts}
                        values={values}
                        collaborationId={taskHid}
                        formCollaborationEditorsWrapper={CollaboratorsWrapper}
                        publishContext={false}
                        actionRef={actionRef}
                        closeRef={closeRef}
                        onSubmit={onSubmit}
                    />
                </Box>
            )}

            {stillOpen && config ? (
                <Stack spacing={1} sx={{ pt: 2 }}>
                    {buttons.map((button) => (
                        <WorkflowTaskButton key={button.key} button={button} onPress={press} disabled={busy} size="large" fullWidth />
                    ))}
                </Stack>
            ) : (
                <CloseButton onClose={onClose} />
            )}
        </ScreenFrame>
    );
}

function CloseButton({ onClose }: { onClose: () => void }) {
    return (
        <Box sx={{ pt: 2 }}>
            <Button variant="outlined" size="large" fullWidth onClick={onClose}><T>Close</T></Button>
        </Box>
    );
}

/** Full-height column inside the safe area; the bottom inset pads the button bar. */
function ScreenFrame({ children, containerRef }: { children: React.ReactNode; containerRef?: React.Ref<HTMLDivElement> }) {
    return (
        <Box
            ref={containerRef}
            sx={{
                minHeight: "100dvh",
                display: "flex",
                flexDirection: "column",
                boxSizing: "border-box",
                pt: "calc(16px + env(safe-area-inset-top))",
                pb: "calc(16px + env(safe-area-inset-bottom))",
                pl: "calc(16px + env(safe-area-inset-left))",
                pr: "calc(16px + env(safe-area-inset-right))",
            }}
        >
            {children}
        </Box>
    );
}
