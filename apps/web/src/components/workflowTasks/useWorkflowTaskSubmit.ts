import type { IWorkflowTaskButton, IWorkflowTaskWire } from "herp-types";
import type { FormActionRef, FormActionSubmit } from "../forms/FormAction";
import { WORKFLOW_TASK_SUBMIT_KEY } from "herp-types";
import { useCallback, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import Axios from "axios";
import { userAtom } from "../user/UserContext";
import { getHid } from "../../utils/helper";
import { submitWorkflowTask } from "./workflowTasksApi";

/**
 * @file `useWorkflowTaskSubmit`: the submit logic of a workflow user task, shared by the desktop
 * task dialog and the mobile task screen — pressing a configured button, submitting the form
 * values, busy and error state, scrolling to an invalid field, detecting a save blocked outside
 * the form, acknowledging a task without a form (`display` tasks), and treating a lost response
 * as success when the task turned out submitted.
 */

/** Selector of a field the form marked invalid (MUI inputs carry it once a field has an error). */
export const INVALID_FIELD_SELECTOR = '[aria-invalid="true"]';

export type WorkflowTaskSubmitOptions = {
    /** Task being filled; undefined while none is shown (every press is then a no-op). */
    taskHid: string | undefined;
    /** The task's effective button list (`workflowTaskButtons(task.buttons)`). */
    buttons: IWorkflowTaskButton[];
    /** The task has no form (a `display` task): every button only acknowledges — it completes
     *  the task without values and never touches `actionRef`. */
    withoutForm?: boolean;
    /** The task was completed by this user — with the button that completed it. */
    onSuccess?: (button: IWorkflowTaskButton) => void;
    /** A submit failed validation and the form marks a field invalid: the first one. */
    onInvalid?: (firstInvalid: HTMLElement) => void;
    /** Scope of the invalid-field lookup; the whole document when omitted. */
    containerRef?: React.RefObject<HTMLElement | null>;
};

export type WorkflowTaskSubmit = {
    /** Pass to `<Form actionRef>` — the submitting buttons save through it. */
    actionRef: React.MutableRefObject<FormActionRef | null>;
    /** Pass to `<Form onSubmit>` — delivers the validated values with the pressed button's key. */
    onSubmit: FormActionSubmit;
    /** A button was pressed: submitting buttons validate + deliver the form, dismiss buttons
     *  complete the task without values. Ignored while busy. */
    press: (button: IWorkflowTaskButton) => void;
    /** Clears error and blocked (e.g. when the host closes). */
    reset: () => void;
    /** A press is in flight — hosts disable the buttons. */
    busy: boolean;
    /** The server refused the submit (or it could not be reached and did not land). */
    error: string | undefined;
    /** Validation failed without any visibly invalid field — the save is blocked by something
     *  the user cannot see or fix in the form (a required field no layout places). */
    blocked: boolean;
};

/** The readable message of a failed task request (the server's `error`/`message`). */
export function workflowTaskErrorMessage(error: unknown): string {
    if (Axios.isAxiosError<{ error?: string; message?: string } | undefined>(error)) {
        const data = error.response?.data;
        return data?.error ?? data?.message ?? error.message;
    }
    return error instanceof Error ? error.message : String(error);
}

/** Resolves after the next paint, so a validation's error marks are committed to the DOM. */
function afterNextPaint(): Promise<void> {
    return new Promise((resolve) => {
        const next = typeof requestAnimationFrame === "function"
            ? requestAnimationFrame
            : (callback: () => void) => setTimeout(callback, 16);
        next(() => setTimeout(resolve, 0));
    });
}

/**
 * Submit logic of a workflow task form, shared by the desktop task dialog and the mobile task
 * screen. The host renders `<Form actionRef={actionRef} onSubmit={onSubmit}>` and one button per
 * entry of `buttons` calling `press`.
 *
 * A submit that fails on the network (no response) may still have landed: the task is then
 * refetched and counts as completed when it is `done` and was submitted by the current user.
 */
export default function useWorkflowTaskSubmit(options: WorkflowTaskSubmitOptions): WorkflowTaskSubmit {
    const queryClient = useQueryClient();
    const user = useAtomValue(userAtom);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);
    const [blocked, setBlocked] = useState(false);
    const actionRef = useRef<FormActionRef | null>(null);

    // Latest options and user, read by the stable callbacks below.
    const optionsRef = useRef(options);
    optionsRef.current = options;
    const userHidRef = useRef("");
    userHidRef.current = getHid(user);

    const busyRef = useRef(false);
    // The button whose press triggered the imperative form save — read by onSubmit.
    const pressedRef = useRef<string>(WORKFLOW_TASK_SUBMIT_KEY);
    // Whether the pending save reached onSubmit: a failed save without it failed validation.
    const submitAttemptedRef = useRef(false);

    const setBusyState = useCallback((value: boolean) => {
        busyRef.current = value;
        setBusy(value);
    }, []);

    /** After a network failure: did our submit land anyway? */
    const landedAnyway = useCallback(async (taskHid: string): Promise<boolean> => {
        try {
            const task = await queryClient.fetchQuery<IWorkflowTaskWire>({
                queryKey: [`/workflows/tasks/${taskHid}`],
                staleTime: 0,
            });
            const userHid = userHidRef.current;
            return task?.status === "done" && !!userHid && getHid(task.submittedBy) === userHid;
        } catch {
            return false;
        }
    }, [queryClient]);

    const complete = useCallback(async (button: IWorkflowTaskButton, values: Record<string, unknown>): Promise<boolean> => {
        const taskHid = optionsRef.current.taskHid;
        if (!taskHid) return false;
        try {
            await submitWorkflowTask(taskHid, values, button.key);
        } catch (submitError) {
            const networkFailure = Axios.isAxiosError(submitError) && !submitError.response;
            if (!networkFailure || !(await landedAnyway(taskHid))) {
                setError(workflowTaskErrorMessage(submitError));
                return false;
            }
        }
        setError(undefined);
        optionsRef.current.onSuccess?.(button);
        return true;
    }, [landedAnyway]);

    const onSubmit = useCallback<FormActionSubmit>(async (values) => {
        submitAttemptedRef.current = true;
        const key = pressedRef.current;
        const button = optionsRef.current.buttons.find((entry) => entry.key === key)
            ?? { key: WORKFLOW_TASK_SUBMIT_KEY, submit: true };
        // Never rejects: a refused submit is reported through `error`, not as a failed save.
        await complete(button, values as Record<string, unknown>);
    }, [complete]);

    const onValidationFailed = useCallback(async () => {
        await afterNextPaint();
        const scope: ParentNode = optionsRef.current.containerRef?.current ?? document;
        const firstInvalid = scope.querySelector<HTMLElement>(INVALID_FIELD_SELECTOR);
        if (firstInvalid) {
            optionsRef.current.onInvalid?.(firstInvalid);
        } else {
            setBlocked(true);
        }
    }, []);

    const press = useCallback((button: IWorkflowTaskButton) => {
        if (busyRef.current || !optionsRef.current.taskHid) return;
        setBusyState(true);
        setError(undefined);
        setBlocked(false);

        if (button.submit === false || optionsRef.current.withoutForm) {
            // Dismiss or acknowledge (no form): complete without values, no validation.
            void complete(button, {}).finally(() => setBusyState(false));
            return;
        }

        const form = actionRef.current;
        if (!form) {
            setBusyState(false);
            return;
        }
        // Validate + collect through the form (imperative save) — its onSubmit delivers with the
        // pressed key.
        pressedRef.current = button.key;
        submitAttemptedRef.current = false;
        form.saved((success) => {
            if (success || submitAttemptedRef.current) {
                setBusyState(false);
                return;
            }
            void onValidationFailed().finally(() => setBusyState(false));
        });
    }, [complete, onValidationFailed, setBusyState]);

    const reset = useCallback(() => {
        setError(undefined);
        setBlocked(false);
    }, []);

    return useMemo(
        () => ({ actionRef, onSubmit, press, reset, busy, error, blocked }),
        [onSubmit, press, reset, busy, error, blocked],
    );
}
