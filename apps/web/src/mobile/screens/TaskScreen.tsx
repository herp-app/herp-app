import type { IWorkflowTaskButton, IWorkflowTaskWire } from "herp-types";
import { Alert, Button, CircularProgress, Text } from "herp-ui";
import type { FormCloseRef } from "../../components/forms/formHelper/FormWindowCloseHandler";
import type { PageBridge } from "../bridge/pageBridge";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { workflowTaskAcknowledgeButtons, workflowTaskButtons, workflowTaskDisplayTarget, workflowTaskFileIntake, workflowTaskKind } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import Axios from "axios";
import { Box } from "@mui/material";
import Form from "../../components/forms/Form";
import RecordDockColumn from "../../app/modal/RecordDockColumn";
import { RecordDockProvider } from "../../app/modal/RecordWindow";
import T from "../../components/translation/Translation";
import { workflowTaskFormConfig } from "../../components/workflowTasks/workflowTaskForm";
import useWorkflowTaskSubmit from "../../components/workflowTasks/useWorkflowTaskSubmit";
import TaskDisplayBody from "../../components/workflowTasks/TaskDisplayBody";
import TaskCaptureFiles from "../../components/workflowTasks/TaskCaptureFiles";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import useShellTaskBar from "../bridge/useShellTaskBar";
import placement from "../../ui/loadingIndicators/progressPlacement.module.css";
import outer from "../../ui/spacing/outerSpacing.module.css";
import u from "../../ui/layout/utils.module.css";

/**
 * @file Mobile task screen: one workflow user task — a `form` task with its form and live
 * collaboration (and the file area of a task that takes files, e.g. Capture photo opened as the
 * page), a `display` task with its record read-only through a display; the configured
 * (acknowledge) buttons are drawn by the shell's native task bar (useShellTaskBar), never in the
 * page. Submits through useWorkflowTaskSubmit, reports `submitted` to the shell and keeps the form
 * mounted when only a background refetch fails.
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

/** No task bar: the task is not (or no longer) open, or cannot be shown. */
const NO_BUTTONS: ReadonlyArray<IWorkflowTaskButton> = Object.freeze([]);

type Props = {
    /** The shell bridge: the task's buttons go to its native task bar. */
    bridge: Pick<PageBridge, "post" | "subscribe">;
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
 * A workflow task's fill-in form as a full screen: header and the task form (same collaboration
 * room as the desktop dialog). The task's buttons float in the shell's native bar while the task
 * is open; the content is padded by the inset the shell reports, so the bar never hides it. A
 * validation failure scrolls to the first invalid field; a save blocked by something the form does
 * not show is reported inline. A `display` task shows its record instead of a form; only an
 * acknowledge button completes it — the shell's Done / back closes the screen and leaves the task
 * open. A task that is no longer open (or not available) shows an inline Close instead of the bar.
 */
export default function TaskScreen({ bridge, taskHid, closeRef, onLoaded, onSubmitted, onClose }: Props) {
    const queryKey = useMemo(() => [`/workflows/tasks/${taskHid}`], [taskHid]);
    const { data: task, error, refetch } = useQuery<IWorkflowTaskWire>({ queryKey, retry: retryUnlessNotFound });
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [completedWith, setCompletedWith] = useState<IWorkflowTaskButton | undefined>(undefined);

    // Completed, withdrawn or picked up by someone else: the task event carries its hid.
    useSystemEvents(["workflowTask"], [], (event) => {
        if (String(event.payload?.content ?? "") === taskHid) void refetch();
    });

    const isDisplay = workflowTaskKind(task?.kind) === "display";
    const config = useMemo(() => (task && workflowTaskKind(task.kind) === "form" ? workflowTaskFormConfig(task.formSchema) : undefined), [task]);
    const displayTarget = useMemo(() => (task && workflowTaskKind(task.kind) === "display" ? workflowTaskDisplayTarget(task.displayTarget) : undefined), [task]);
    const buttons = useMemo(
        () => (workflowTaskKind(task?.kind) === "display" ? workflowTaskAcknowledgeButtons(task?.buttons) : workflowTaskButtons(task?.buttons)),
        [task],
    );
    const values = useMemo(() => (task?.initialValues ? { _hid: "", ...task.initialValues } : undefined), [task]);
    const intake = useMemo(() => (task && workflowTaskKind(task.kind) === "form" ? workflowTaskFileIntake(task.fileIntake) : undefined), [task]);
    const [uploading, setUploading] = useState(false);
    const refreshFiles = useCallback(() => { void refetch(); }, [refetch]);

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
        // A task that only takes files has no form: its buttons complete it without values.
        withoutForm: isDisplay || (!config && Boolean(intake)),
        onSuccess,
        onInvalid,
        containerRef,
    });

    const stillOpen = task?.status === "open" && !completedWith;
    const showsTask = Boolean(task) && !(error && isTaskGone(error)) && (Boolean(config) || Boolean(displayTarget) || Boolean(intake));
    const barButtons = stillOpen && showsTask ? buttons : NO_BUTTONS;
    // The bar waits while a file uploads; the server refuses a submit below the task's minimum.
    const bottomInset = useShellTaskBar({ bridge, buttons: barButtons, busy: busy || uploading, onPress: press });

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
                <CircularProgress className={`${placement.centered} ${placement.spaceTop6}`} />
            </ScreenFrame>
        );
    }

    return (
        <ScreenFrame containerRef={containerRef} bottomInset={bottomInset}>
            <Box sx={{ mb: 2 }}>
                <Text variant="h6" component="h1">{task.title}</Text>
                {task.description && (
                    <Text className={u.mt05} color="muted">{task.description}</Text>
                )}
                {task.due && (
                    <Text className={u.mt05} variant="caption" color="muted" component="div">
                        <T>Due</T>: {new Date(task.due).toLocaleString()}
                    </Text>
                )}
            </Box>

            {completedWith && (
                <Alert severity="success" className={outer.mb2}><T>The task has been completed.</T></Alert>
            )}
            {!stillOpen && !completedWith && (
                <Alert severity="info" className={outer.mb2}><T>This task has already been completed or withdrawn</T></Alert>
            )}
            {Boolean(error) && (
                <Alert severity="warning" className={outer.mb2}><T>The task could not be refreshed.</T></Alert>
            )}
            {submitError && <Alert severity="error" className={outer.mb2}>{submitError}</Alert>}
            {blocked && (
                <Alert severity="warning" className={outer.mb2}>
                    <T>The form cannot be saved because of a value this form does not show.</T>
                </Alert>
            )}
            {stillOpen && !isDisplay && !config && !intake && (
                <Alert severity="error" className={outer.mb2}><T>The task form cannot be rendered</T></Alert>
            )}
            {stillOpen && isDisplay && !displayTarget && (
                <Alert severity="error" className={outer.mb2}><T>The task names no record to show</T></Alert>
            )}

            {stillOpen && displayTarget && (
                <Box sx={{ flex: 1 }}>
                    <TaskDisplayBody key={taskHid} contentHid={displayTarget.contentId} displayHid={displayTarget.display} />
                </Box>
            )}

            {stillOpen && intake && (
                <TaskCaptureFiles
                    key={taskHid}
                    taskHid={taskHid}
                    intake={intake}
                    files={task.files ?? []}
                    onChanged={refreshFiles}
                    onUploadingChange={setUploading}
                    capture
                    disabled={busy}
                />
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

            {/* While the task is open its buttons are in the shell's task bar. */}
            {!(stillOpen && showsTask) && <CloseButton onClose={onClose} />}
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

type ScreenFrameProps = {
    children: React.ReactNode;
    containerRef?: React.Ref<HTMLDivElement>;
    /** CSS pixels the shell's task bar covers at the bottom (its `viewport`); 0 without a bar. */
    bottomInset?: number;
};

/** Inline style that carries the bar's inset as a CSS variable for the bottom padding. */
type ScreenFrameStyle = React.CSSProperties & { "--task-bar-inset": string };

/**
 * Full-height column inside the safe area; the bottom padding clears the shell's task bar. The inset
 * goes in as an inline CSS variable, so a changing inset (the keyboard moving) does not create a new
 * style class every time. A record window opened from the task's form (choose or create a referenced
 * record) covers the screen as a page of its own with a back arrow, not a centred window.
 */
function ScreenFrame({ children, containerRef, bottomInset = 0 }: ScreenFrameProps) {
    const style: ScreenFrameStyle = { "--task-bar-inset": `${bottomInset}px` };
    return (
        <RecordDockProvider>
        <Box
            ref={containerRef}
            style={style}
            sx={{
                position: "relative",
                minHeight: "100dvh",
                display: "flex",
                flexDirection: "column",
                boxSizing: "border-box",
                pt: "calc(16px + env(safe-area-inset-top))",
                pb: "calc(16px + max(var(--task-bar-inset), env(safe-area-inset-bottom)))",
                pl: "calc(16px + env(safe-area-inset-left))",
                pr: "calc(16px + env(safe-area-inset-right))",
            }}
        >
            {children}
            <RecordDockColumn overlay="screen" />
        </Box>
        </RecordDockProvider>
    );
}
