import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { workflowTaskKind } from "herp-types";
import { Badge, Button, Chip, Icon, IconButton, List, ListItem, ListItemIcon, ListItemText, Popover, Text, Tooltip } from "herp-ui";
import T, { translateKnown, useT } from "../translation/Translation";
import { activeWorkflowTaskAtom, workflowTasksAtom } from "../workflowTasks/TaskInboxContext";
import TaskFormDialog from "../workflowTasks/TaskFormDialog";
import TaskInboxSync from "../workflowTasks/TaskInboxSync";
import { clearAllNotificationsAtom, markAllReadAtom, notificationsAtom } from "../notifications/NotificationContext";
import { dismissServerNotification, markServerNotificationRead } from "../notifications/notificationsApi";
import NotificationSync from "../notifications/NotificationSync";
import { useDisplayTimeZone } from "../../utils/displayTimeZone";
import { localeTimestamp } from "../../utils/relativeTime";
import InboxNotificationRow from "./InboxNotificationRow";
import styles from "./InboxButton.module.css";

/**
 * @file The merged inbox in the app bar (hERP Screens – Improved): one bell for workflow tasks and
 * notifications. The red number counts open tasks, the blue dot shows unread notifications. The
 * panel lists "To do" (tasks, each with Open) above "Updates" (notifications), filtered by the chips
 * All · Tasks · Notifications. Mounts the task and notification syncs and the task dialog. The title
 * of a task shows in the user's language when it has a translation, its due time in the display zone.
 */

type InboxFilter = "all" | "tasks" | "notifications";

export default function InboxButton() {
    const t = useT();
    const zone = useDisplayTimeZone();
    const tasks = useAtomValue(workflowTasksAtom);
    const setActiveTask = useSetAtom(activeWorkflowTaskAtom);
    const notifications = useAtomValue(notificationsAtom);
    const markAllRead = useSetAtom(markAllReadAtom);
    const clearAll = useSetAtom(clearAllNotificationsAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
    const [filter, setFilter] = React.useState<InboxFilter>("all");
    const close = () => setAnchorEl(null);

    // Unread = backend hasn't marked it read (server-backed) / still active
    // (local), and it's sitting in the inbox (hidden, not shown as a toast).
    const unreadCount = notifications.filter((notification) =>
        notification.hidden && (notification.serverId ? !notification.read : !notification.closed)
    ).length;
    const sortedNotifications = React.useMemo(
        () => [...notifications].sort((a, b) => b.date.getTime() - a.date.getTime()),
        [notifications],
    );

    const handleMarkAllRead = () => {
        notifications.forEach((n) => {
            if (n.serverId && !n.read) markServerNotificationRead(n.serverId);
        });
        markAllRead();
    };

    // Delete every notification — server-backed ones are soft-deleted on the
    // backend (role-wide), then the whole list is cleared locally.
    const handleDeleteAll = () => {
        notifications.forEach((n) => {
            if (n.serverId) dismissServerNotification(n.serverId);
        });
        clearAll();
    };

    const label = t("Inbox: $tasks$ tasks, $notifications$ new notifications", {
        "$tasks$": tasks.length,
        "$notifications$": unreadCount,
    });
    const filters: Array<{ id: InboxFilter; label: string; count?: number }> = [
        { id: "all", label: t("All") },
        { id: "tasks", label: t("Tasks"), count: tasks.length },
        { id: "notifications", label: t("Notifications"), count: unreadCount },
    ];

    return <>
        {/* Pull the task inbox (/events) and the notifications (/notifications socket) into the atoms. */}
        <TaskInboxSync />
        <NotificationSync />
        <Tooltip title={t("Inbox")}>
            <IconButton
                color="inherit"
                size="large"
                aria-label={label}
                aria-expanded={anchorEl !== null}
                data-open={anchorEl !== null ? "" : undefined}
                className={styles.button}
                onClick={(event) => setAnchorEl(event.currentTarget)}
            >
                <Badge badgeContent={tasks.length}>
                    <Badge variant="dot" color="primary" invisible={unreadCount === 0} anchorOrigin={{ vertical: "bottom", horizontal: "right" }}>
                        <Icon name="notifications_none" size="lg" />
                    </Badge>
                </Badge>
            </IconButton>
        </Tooltip>

        <Popover open={anchorEl !== null} anchorEl={anchorEl} onClose={close} placement="bottom-end" aria-label={t("Inbox")} className={styles.panel}>
            <div className={styles.head}>
                <Text variant="heading" component="h2"><T>Inbox</T></Text>
                <Button variant="text" size="small" disabled={unreadCount === 0} onClick={handleMarkAllRead}>
                    <T>Mark all as read</T>
                </Button>
            </div>
            <div role="group" aria-label={t("Show")} className={styles.filters}>
                {filters.map((f) => (
                    <Chip
                        key={f.id}
                        size="medium"
                        variant="outlined"
                        selected={filter === f.id}
                        onClick={() => setFilter(f.id)}
                        label={<>{f.label}{f.count ? <span className={styles.count}>{f.count}</span> : null}</>}
                    />
                ))}
            </div>

            <div className={styles.scroll}>
                {filter !== "notifications" && (
                    <section aria-label={t("To do")}>
                        <Text variant="label" color="muted" component="h3" className={styles.sectionTitle}>
                            <T>To do · assigned to you</T>
                        </Text>
                        {tasks.length === 0
                            ? <Text color="muted" className={styles.empty}><T>No open tasks</T></Text>
                            : <List dense disablePadding>
                                {tasks.map((task) => (
                                    <ListItem
                                        key={String(task._hid)}
                                        className={styles.taskItem}
                                        secondaryAction={
                                            <Button
                                                variant="outlined"
                                                size="small"
                                                aria-label={`${t("Open task")}: ${translateKnown(task.title)}`}
                                                onClick={() => {
                                                    setActiveTask(task);
                                                    close();
                                                }}
                                            >
                                                <T>Open task</T>
                                            </Button>
                                        }
                                    >
                                        <ListItemIcon className={styles.taskIcon}>
                                            {workflowTaskKind(task.kind) === "display"
                                                ? <Icon name="info_outline" size="md" label={t("Information")} />
                                                : <Icon name="task_alt" size="md" label={t("Form")} />}
                                        </ListItemIcon>
                                        <ListItemText
                                            primary={<span className={styles.strong}>{translateKnown(task.title)}</span>}
                                            secondary={(task.description || task.due) ? <>
                                                {task.description && <span className={styles.line}>{task.description}</span>}
                                                {task.due && <span className={styles.line}><T>Due</T>: {localeTimestamp(task.due, zone)}</span>}
                                            </> : undefined}
                                        />
                                    </ListItem>
                                ))}
                            </List>}
                    </section>
                )}

                {filter !== "tasks" && (
                    <section aria-label={t("Updates")}>
                        <div className={styles.sectionHead}>
                            <Text variant="label" color="muted" component="h3"><T>Updates</T></Text>
                            {notifications.length > 0 && (
                                <Button variant="text" size="small" color="inherit" onClick={handleDeleteAll}>
                                    <T>Delete all</T>
                                </Button>
                            )}
                        </div>
                        {sortedNotifications.length === 0
                            ? <Text color="muted" className={styles.empty}><T>No Notifications here</T></Text>
                            : <List dense disablePadding>
                                {sortedNotifications.map((notification) => (
                                    <InboxNotificationRow key={notification.id} notification={notification} onNavigate={close} />
                                ))}
                            </List>}
                    </section>
                )}
            </div>
        </Popover>

        <TaskFormDialog />
    </>;
}
