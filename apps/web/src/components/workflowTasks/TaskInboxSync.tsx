import type { IWorkflowTaskWire } from "herp-types";
import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { userAtom } from "../user/UserContext";
import {
    activeWorkflowTaskAtom,
    autoOpenScopedWorkflowTasksAtom,
    autoOpenWorkflowTaskAtom,
    firedWorkflowJobsAtom,
    openNextPendingWorkflowTaskAtom,
    pendingAutoOpenWorkflowTasksAtom,
    workflowTasksAtom,
} from "./TaskInboxContext";
import { addedIds } from "./autoOpenTask";
import { fetchMyWorkflowTasks } from "./workflowTasksApi";

/**
 * @file TaskInboxSync: bridges workflow-task events into the inbox atoms and opens tasks on their
 * own — `triggerDevice` tasks of jobs fired in this tab, `allDevices` tasks on the server's `open`
 * event — without ever replacing an active dialog.
 */

/**
 * Bridges workflow-task events into the inbox atoms. Task changes travel the
 * generic `/events` stream as hid+role signals only — the authoritative list
 * is re-fetched through the permission-gated REST inbox on every signal for
 * one of the user's roles, so a task picked by one role member disappears
 * for the others.
 *
 * Auto-open (each task at most once per tab):
 * - `create`: after the refresh, the created task opens when its job was
 *   fired in this tab and the task is meant for the triggering device.
 * - A job registered after its task's `create` already arrived (the event
 *   beat the trigger POST response) is caught by the fired-jobs effect —
 *   every such task of the job opens or queues.
 * - `open` (the node's "On all devices" mode) opens the announced task.
 * While a dialog is open, a task to open queues and opens once it closes.
 * Renders nothing — mounted alongside the inbox button.
 */
export default function TaskInboxSync() {
    const user = useAtomValue(userAtom);
    const setTasks = useSetAtom(workflowTasksAtom);
    const autoOpen = useSetAtom(autoOpenWorkflowTaskAtom);
    const openNextPending = useSetAtom(openNextPendingWorkflowTaskAtom);
    const activeTask = useAtomValue(activeWorkflowTaskAtom);
    const pending = useAtomValue(pendingAutoOpenWorkflowTasksAtom);
    const firedJobs = useAtomValue(firedWorkflowJobsAtom);

    const roleHids = React.useMemo(() => (user.roles ?? []).map((role) => String(role)), [user.roles]);

    const autoOpenFromScope = useSetAtom(autoOpenScopedWorkflowTasksAtom);

    const refresh = React.useCallback(async (): Promise<IWorkflowTaskWire[] | undefined> => {
        try {
            const tasks = await fetchMyWorkflowTasks();
            setTasks(tasks);
            return tasks;
        } catch {
            /* best-effort — the next signal re-syncs */
            return undefined;
        }
    }, [setTasks]);

    // Initial inbox load (and reload on user switch). Loading never auto-opens: only a task
    // change signalled while this tab is open does.
    React.useEffect(() => {
        if (roleHids.length > 0) void refresh();
        else setTasks([]);
    }, [roleHids, refresh, setTasks]);

    useSystemEvents(["workflowTask"], [], (event) => {
        const role = String(event.payload?.data ?? "");
        if (!roleHids.includes(role)) return;
        const taskHid = String(event.payload?.content ?? "");
        void refresh().then((tasks) => {
            if (!tasks || !taskHid) return;
            if (event.action === "create") {
                autoOpenFromScope({ taskHid });
            } else if (event.action === "open") {
                const task = tasks.find((entry) => String(entry._hid) === taskHid);
                if (task) autoOpen(task);
            }
        });
    });

    // A job registered after its task's `create` signal: pick among that job's tasks. Jobs
    // already in the list when the tab mounted (restored from sessionStorage) never re-open
    // their tasks on mount.
    const knownJobsRef = React.useRef<ReadonlyArray<string>>(firedJobs);
    React.useEffect(() => {
        const jobIds = addedIds(knownJobsRef.current, firedJobs);
        knownJobsRef.current = firedJobs;
        if (jobIds.length > 0) autoOpenFromScope({ jobIds });
    }, [firedJobs, autoOpenFromScope]);

    // A queued task opens once the active dialog closed.
    React.useEffect(() => {
        if (!activeTask && pending.length > 0) openNextPending();
    }, [activeTask, pending, openNextPending]);

    return null;
}
