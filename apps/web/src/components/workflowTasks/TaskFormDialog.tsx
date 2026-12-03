import React from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Text, type DialogProps } from "herp-ui";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { IWorkflowTaskButton, IWorkflowTaskFileWire, WorkflowTaskDialogSize } from "herp-types";
import { workflowTaskAcknowledgeButtons, workflowTaskButtons, workflowTaskDialogSize, workflowTaskDisplayTarget, workflowTaskFileIntake, workflowTaskKind } from "herp-types";
import Form from "../forms/Form";
import T, { t as translateText, translateKnown } from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { workflowTaskFormConfig } from "./workflowTaskForm";
import useWorkflowTaskSubmit, { workflowTaskErrorMessage } from "./useWorkflowTaskSubmit";
import WorkflowTaskButton from "./WorkflowTaskButton";
import TaskDisplayBody from "./TaskDisplayBody";
import TaskCaptureFiles from "./TaskCaptureFiles";
import useAutofocusFirstField from "./useAutofocusFirstField";
import { cancelWorkflowTask, fetchMyWorkflowTasks } from "./workflowTasksApi";
import { useDisplayTimeZone } from "../../utils/displayTimeZone";
import { localeTimestamp } from "../../utils/relativeTime";
import outer from "../../ui/spacing/outerSpacing.module.css";
import u from "../../ui/layout/utils.module.css";
import styles from "./TaskFormDialog.module.css";

/**
 * @file Desktop dialog of an open workflow user task: renders the task's form (`form` task) or
 * its record read-only through a display (`display` task) with its configured buttons, plus the
 * file area of a task that takes files (Capture photo), and submits / acknowledges through
 * useWorkflowTaskSubmit. A form task opens with the caret in its first field (keyboard-wedge
 * scanners type straight into it, e.g. a Scan code task's code). The title and the description of
 * a task show in the user's language when they have a translation. The due time shows in the
 * display zone. A task its workflow marks cancellable offers "Cancel workflow", which asks first
 * and then cancels the whole run.
 */

// Stable component (module scope, see Form's memo note): presence chips of
// everyone currently in the task form, rendered above the fields.
const CollaboratorsWrapper = ({ children }: { children: React.ReactElement }) => (
    <Stack direction="row" flexWrap="wrap" spacing={0.5} className={u.mb1}>{children}</Stack>
);

/** The node's size step as dialog widths. `full` drops the breakpoint cap —
 *  the dialog still keeps its margin to the viewport, so no step outgrows a screen. */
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
 * A task that takes files shows its file area (above the form, if it has one); without a form
 * its submit carries no values. The standard button waits for running uploads and the task's
 * minimum of files.
 */
export default function TaskFormDialog() {
    const [task, setTask] = useAtom(activeWorkflowTaskAtom);
    const tasks = useAtomValue(workflowTasksAtom);
    const setTasks = useSetAtom(workflowTasksAtom);
    const zone = useDisplayTimeZone();
    const [uploading, setUploading] = React.useState(false);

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
    const intake = React.useMemo(
        () => (task && workflowTaskKind(task.kind) === "form" ? workflowTaskFileIntake(task.fileIntake) : undefined),
        [task],
    );
    const taskHid = task ? String(task._hid) : undefined;

    const { actionRef, onSubmit, press, reset, busy, error } = useWorkflowTaskSubmit({
        taskHid,
        buttons,
        // A task that only takes files has no form: its buttons complete it without values.
        withoutForm: isDisplay || (!config && Boolean(intake)),
        onSuccess: () => setTask(undefined),
    });

    // The files come from the live inbox entry (refreshed on every task event), not from the
    // snapshot the dialog opened with.
    const liveTask = taskHid !== undefined ? tasks.find((entry) => String(entry._hid) === taskHid) : undefined;
    const files: IWorkflowTaskFileWire[] = liveTask?.files ?? task?.files ?? [];
    const refreshFiles = React.useCallback(() => {
        fetchMyWorkflowTasks().then(setTasks).catch(() => { /* the next task event re-syncs */ });
    }, [setTasks]);
    const waitsForFiles = React.useCallback((button: IWorkflowTaskButton) => (
        Boolean(intake) && button.submit !== false && (uploading || files.length < (intake?.minFiles ?? 0))
    ), [intake, uploading, files.length]);

    // Cancelling asks first: it ends the whole workflow run, not only this task.
    const [confirmingCancel, setConfirmingCancel] = React.useState(false);
    const [cancelling, setCancelling] = React.useState(false);
    const [cancelError, setCancelError] = React.useState<string>();

    const close = React.useCallback(() => {
        setTask(undefined);
        setConfirmingCancel(false);
        setCancelError(undefined);
        reset();
    }, [setTask, reset]);

    const cancelWorkflow = React.useCallback(() => {
        if (!taskHid) return;
        setCancelling(true);
        setCancelError(undefined);
        cancelWorkflowTask(taskHid)
            .then(() => {
                close();
                refreshFiles();
            })
            .catch((reason: unknown) => {
                setCancelError(workflowTaskErrorMessage(reason));
                setConfirmingCancel(false);
            })
            .finally(() => setCancelling(false));
    }, [taskHid, close, refreshFiles]);

    // Another role member may complete the task while the dialog is open —
    // the event-driven refetch removes it from the open list.
    const stillOpen = taskHid !== undefined && tasks.some((entry) => String(entry._hid) === taskHid);

    // Callback ref: the dialog content mounts inside a portal after this component's first commit.
    const [contentElement, setContentElement] = React.useState<HTMLElement | null>(null);
    useAutofocusFirstField(contentElement, stillOpen && Boolean(config), taskHid);

    if (!task || !taskHid) return null;

    return (
        <Dialog open fullWidth maxWidth={DIALOG_WIDTHS[workflowTaskDialogSize(task.dialogSize)]} onClose={close} closeText={translateText("Close")}>
            {/* The kit dialog's close button sits in the title (it calls onClose). */}
            <DialogTitle>{translateKnown(task.title)}</DialogTitle>
            <DialogContent ref={setContentElement}>
                {task.description && (
                    <Text className={u.mb1} color="muted">{translateKnown(task.description)}</Text>
                )}
                {task.due && (
                    <Text className={u.mb1} variant="caption" color="muted" component="div">
                        <T>Due</T>: {localeTimestamp(task.due, zone)}
                    </Text>
                )}
                {!stillOpen && (
                    <Alert severity="info" className={outer.my1}>
                        <T>This task has already been completed or withdrawn</T>
                    </Alert>
                )}
                {error && <Alert severity="error" className={outer.my1}>{error}</Alert>}
                {cancelError && <Alert severity="error" className={outer.my1}>{cancelError}</Alert>}
                {stillOpen && !isDisplay && !config && !intake && (
                    <Alert severity="error" className={outer.my1}>
                        <T>The task form cannot be rendered</T>
                    </Alert>
                )}
                {stillOpen && isDisplay && !displayTarget && (
                    <Alert severity="error" className={outer.my1}>
                        <T>The task names no record to show</T>
                    </Alert>
                )}
                {stillOpen && displayTarget && (
                    <TaskDisplayBody key={taskHid} contentHid={displayTarget.contentId} displayHid={displayTarget.display} />
                )}
                {stillOpen && intake && (
                    <TaskCaptureFiles
                        key={taskHid}
                        taskHid={taskHid}
                        intake={intake}
                        files={files}
                        onChanged={refreshFiles}
                        onUploadingChange={setUploading}
                        disabled={busy}
                    />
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
            {stillOpen && confirmingCancel && (
                <DialogActions>
                    <Text color="muted" className={styles.confirmText}>
                        <T>Cancel the whole workflow? Records it already created stay.</T>
                    </Text>
                    <Button onClick={() => setConfirmingCancel(false)} disabled={cancelling}><T>Keep</T></Button>
                    <Button color="error" variant="contained" onClick={cancelWorkflow} disabled={cancelling}><T>Yes, cancel</T></Button>
                </DialogActions>
            )}
            {stillOpen && !confirmingCancel && (config || displayTarget || intake) && (
                <DialogActions>
                    {task.cancellable === true && (
                        <Button color="error" onClick={() => setConfirmingCancel(true)} disabled={busy} className={styles.leading}>
                            <T>Cancel workflow</T>
                        </Button>
                    )}
                    {buttons.map((button) => (
                        <WorkflowTaskButton key={button.key} button={button} onPress={press} disabled={busy || waitsForFiles(button)} />
                    ))}
                </DialogActions>
            )}
        </Dialog>
    );
}
