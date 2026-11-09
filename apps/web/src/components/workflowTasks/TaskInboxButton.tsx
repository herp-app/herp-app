import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { workflowTaskKind } from "herp-types";
import { Badge, Icon, IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Popover, Text, Tooltip } from "herp-ui";
import T, { useT } from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "./TaskInboxContext";
import TaskFormDialog from "./TaskFormDialog";
import TaskInboxSync from "./TaskInboxSync";
import styles from "./TaskInboxButton.module.css";

/**
 * @file Top-bar workflow task inbox on herp-ui (IconButton, Badge, Tooltip, Popover, List): open-task
 * badge, the task list (with a kind icon per row) and the task dialog.
 */

/**
 * Top-bar workflow task inbox: badge with the open-task count, a popover
 * list of the caller's tasks and the fill-in dialog. Sits next to the
 * notification bell; the list itself stays open-tasks-only — completed
 * tasks simply disappear (for the whole assignee role).
 */
export default function TaskInboxButton() {
    const t = useT();
    const tasks = useAtomValue(workflowTasksAtom);
    const setActive = useSetAtom(activeWorkflowTaskAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);

    return <>
        {/* Pulls the task inbox over the /events stream into the atoms. */}
        <TaskInboxSync />
        <Tooltip title={t("Tasks")}>
            <IconButton color="inherit" size="large" aria-label={t("Tasks")} onClick={(event) => setAnchorEl(event.currentTarget)}>
                <Badge badgeContent={tasks.length} color="error">
                    <Icon name="assignment_ind" size="lg" />
                </Badge>
            </IconButton>
        </Tooltip>

        <Popover open={anchorEl !== null} anchorEl={anchorEl} onClose={() => setAnchorEl(null)} placement="bottom-end" aria-label={t("Tasks")} className={styles.panel}>
            {tasks.length === 0 && (
                <Text color="muted" className={styles.empty}><T>No open tasks</T></Text>
            )}
            <List dense disablePadding>
                {tasks.map((task) => (
                    <ListItem key={String(task._hid)}>
                        <ListItemButton
                            onClick={() => {
                                setActive(task);
                                setAnchorEl(null);
                            }}
                        >
                            <ListItemIcon>
                                {workflowTaskKind(task.kind) === "display"
                                    ? <Icon name="info_outline" size="md" label={t("Information")} />
                                    : <Icon name="edit_note" size="md" label={t("Form")} />}
                            </ListItemIcon>
                            <ListItemText
                                primary={task.title}
                                secondary={(task.description || task.due) ? <>
                                    {task.description && <span className={styles.line}>{task.description}</span>}
                                    {task.due && <span className={styles.line}><T>Due</T>: {new Date(task.due).toLocaleString()}</span>}
                                </> : undefined}
                            />
                        </ListItemButton>
                    </ListItem>
                ))}
            </List>
        </Popover>

        <TaskFormDialog />
    </>;
}
