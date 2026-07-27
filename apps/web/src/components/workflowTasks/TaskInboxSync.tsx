import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { userAtom } from "../user/UserContext";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import { fetchMyWorkflowTasks } from "./workflowTasksApi";

/**
 * Bridges workflow-task events into the inbox atoms. Task changes travel the
 * generic `/events` stream as hid+role signals only — the authoritative list
 * is re-fetched through the permission-gated REST inbox on every signal for
 * one of the user's roles, so a task picked by one role member disappears
 * for the others. An `open` action (the Ask-user-input node's "direct"
 * delivery mode) additionally opens the fill-in dialog with the announced
 * task. Renders nothing — mounted alongside the inbox button.
 */
export default function TaskInboxSync() {
    const user = useAtomValue(userAtom);
    const setTasks = useSetAtom(workflowTasksAtom);
    const setActive = useSetAtom(activeWorkflowTaskAtom);

    const roleHids = React.useMemo(() => (user.roles ?? []).map((role) => String(role)), [user.roles]);

    const refresh = React.useCallback(async (openTaskHid?: string) => {
        try {
            const tasks = await fetchMyWorkflowTasks();
            setTasks(tasks);
            if (openTaskHid) {
                const task = tasks.find((entry) => String(entry._hid) === openTaskHid);
                if (task) setActive(task);
            }
        } catch {
            /* best-effort — the next signal re-syncs */
        }
    }, [setTasks, setActive]);

    // Initial inbox load (and reload on user switch).
    React.useEffect(() => {
        if (roleHids.length > 0) refresh();
        else setTasks([]);
    }, [roleHids, refresh, setTasks]);

    useSystemEvents(["workflowTask"], [], (event) => {
        const role = String(event.payload?.data ?? "");
        if (!roleHids.includes(role)) return;
        refresh(event.action === "open" ? String(event.payload?.content ?? "") : undefined);
    });

    return null;
}
