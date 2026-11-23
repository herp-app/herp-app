import type { INotificationInstance } from "herp-types";
import { Button, Icon, IconButton, ListItem, ListItemButton, ListItemIcon, ListItemText } from "herp-ui";
import T, { useT } from "../translation/Translation";
import useNotificationContent from "../notifications/useNotificationContent";
import styles from "./InboxButton.module.css";

/**
 * @file One notification in the inbox's "Updates": an icon in a circle tinted by the severity (info
 * neutral, success green, warning amber, error red; also beside an own icon or a mention, and named
 * for screen readers except info), the title (weight 500 while unread), the excerpt and the time, a blue dot while unread and a delete button on hover. A click opens its source
 * content (and closes the panel) or runs its own click handler; with open actions the row is not
 * clickable and shows the actions as buttons instead.
 */

const SEVERITY_ICONS: Record<NonNullable<INotificationInstance["severity"]>, string> = {
    info: "info_outline",
    success: "check_circle_outline",
    warning: "warning_amber",
    error: "error_outline",
};

/**
 * The notification's own icon if it is a Material Icons name, else @ for a mention, else by severity.
 * A mention is a record of type `mention`; the author does not tell, every persisted notification has one.
 */
function notificationIcon(notification: INotificationInstance): string {
    if (notification.icon && /^[a-z0-9_]+$/.test(notification.icon)) return notification.icon;
    if (notification.type === "mention") return "alternate_email";
    return SEVERITY_ICONS[notification.severity ?? "info"];
}

/** Accessible name of a severity worth announcing; info is the plain update and stays unnamed. */
const SEVERITY_NAMES: Partial<Record<NonNullable<INotificationInstance["severity"]>, string>> = {
    success: "Success",
    warning: "Warning",
    error: "Error",
};

type Props = {
    notification: INotificationInstance;
    /** Called after the row navigated to its source, so the panel can close. */
    onNavigate: () => void;
};

export default function InboxNotificationRow({ notification, onNavigate }: Props) {
    const t = useT();
    const { id, title, actions, closed, onClick } = notification;
    const { unread, titleReplace, excerpt, dateLabel, hasSource, close, deleteSelf, markReadNow, openSource } =
        useNotificationContent(notification);
    const showActions = !!actions && !closed;
    const severity = notification.severity ?? "info";
    const severityName = SEVERITY_NAMES[severity];

    const handleClick = () => {
        if (onClick) {
            onClick(id, close);
            return;
        }
        if (hasSource) {
            openSource();
            onNavigate();
            return;
        }
        markReadNow();
    };

    const content = <>
        <ListItemIcon>
            <span className={styles.severity} data-severity={severity}>
                <Icon name={notificationIcon(notification)} size="md" label={severityName ? t(severityName) : undefined} />
            </span>
        </ListItemIcon>
        <span className={styles.noteBody}>
            <ListItemText
                primary={<span className={unread ? styles.strong : undefined}>
                    {title ? <T replace={titleReplace}>{title}</T> : excerpt}
                </span>}
                secondary={<>
                    {title && excerpt && <span className={styles.line}>{excerpt}</span>}
                    <span className={styles.line}>{dateLabel}</span>
                </>}
            />
            {showActions && (
                <span className={styles.actions}>
                    {actions.map((action) => (
                        <Button key={action.label} variant="text" size="small" onClick={() => action.onClick(id, close)}>
                            <T>{action.label}</T>
                        </Button>
                    ))}
                </span>
            )}
        </span>
        <span aria-hidden="true" className={styles.dot} data-unread={unread ? "" : undefined} />
    </>;

    return (
        <ListItem
            className={styles.noteItem}
            secondaryAction={
                <IconButton size="small" aria-label={t("Delete notification")} className={styles.delete} onClick={deleteSelf}>
                    <Icon name="delete_outline" size="sm" />
                </IconButton>
            }
        >
            {showActions
                ? <span className={styles.noteStatic}>{content}</span>
                : <ListItemButton className={styles.noteButton} onClick={handleClick}>{content}</ListItemButton>}
        </ListItem>
    );
}
