import type { IWorkflowTaskWire } from "herp-types";
import { useCallback } from "react";
import type { Manager } from "socket.io-client";
import { useLatest } from "../app/useLatest";
import { useEventsSocket } from "../events/useEventsSocket";
import type { ISessionClient } from "../session/sessionClient";
import { mayAutoOpen, mayOpenInSlot, parseWorkflowTaskEvent, taskToOpenForSignal, WORKFLOW_TASK_SOURCE, type TaskOpenSlot } from "./taskEvents";

/**
 * @file React hook on `/events/workflowTask` (plan §2 "Events sockets"): every task signal for one
 * of the user's roles reloads Open tasks; in the foreground (by the socket) an `open`
 * announcement or the `create` of a task of a job fired here opens that task — while the phone is
 * idle, or over the user's own pages when its job was fired here (mayOpenInSlot).
 */

export interface IUseTaskEventsDeps {
    /** The foreground events connection; undefined in the background. */
    manager: Manager | undefined;
    client: ISessionClient;
    /** Reloads Open tasks and resolves with the loaded list (undefined when it failed). */
    loadOpenTasks(): Promise<IWorkflowTaskWire[] | undefined>;
    /** What is on screen right now (see TaskOpenSlot). */
    openSlot(): TaskOpenSlot;
    isJobFiredHere(jobId: string): boolean;
    isTaskHandled(taskHid: string): boolean;
    openTask(task: IWorkflowTaskWire): void;
}

export function useTaskEvents(deps: IUseTaskEventsDeps): void {
    const depsRef = useLatest(deps);

    const onLog = useCallback((raw: unknown) => {
        const signal = parseWorkflowTaskEvent(raw);
        if (!signal) return;
        const reload = depsRef.current.loadOpenTasks();
        // Busy: the run's watcher deals with its own job; the list only refreshes.
        if (!mayAutoOpen(signal) || depsRef.current.openSlot() === "busy") return;
        void reload.then((tasks) => {
            const current = depsRef.current;
            if (!tasks) return;
            const task = taskToOpenForSignal(signal, tasks, { isFiredHere: current.isJobFiredHere, isHandled: current.isTaskHandled });
            // The slot is read again: the user may have started something while the list loaded.
            if (task && mayOpenInSlot(task, current.openSlot(), current.isJobFiredHere)) current.openTask(task);
        });
    }, [depsRef]);

    useEventsSocket(deps.manager, deps.client, WORKFLOW_TASK_SOURCE, onLog);
}
