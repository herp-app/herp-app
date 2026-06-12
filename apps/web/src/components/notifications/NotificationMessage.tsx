import type { INotificationInstance, IUser, IValues } from "herp-types";
import { Button, IconButton } from "@mui/material";
import { Alert, AlertTitle } from '@mui/material';
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import React from "react";
import { useSetAtom } from "jotai";
import { closeNotificationAtom, hideNotificationAtom, removeNotificationAtom, markReadAtom } from "./NotificationContext";
import formatRelative from 'date-fns/formatRelative'
import T, { useT } from "../translation/Translation";
import { Box } from "@mui/system";
import Axios from "axios";
import Config from "../../Config";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { getLabel } from "../../utils/helper";
import useContentById from "../../utils/useContentById";
import { resolve as resolveExpressions } from "herp-expressions";
import { timelineHighlightAtom } from "../timeline/timelineHighlight";

/** Max length of the comment/body excerpt shown in a notification. */
const MESSAGE_EXCERPT_LENGTH = 130;

type Props = {
    /** Where the message is rendered. In the toast bar, hovering marks it read;
     *  in the popover the read state is handled on open, not per-hover. */
    variant?: "toast" | "history";
} & INotificationInstance;

export default function NotificationMessage(props: Props) {
    const t = useT();
    const {id, message, severity, title, actions, hidden, closed, date, serverId, source, author, read} = props;
    // Unread = backend hasn't marked it read (server-backed) / still active (local).
    const unread = serverId ? !read : !closed;
    const removeAfter = props.removeAfter ? props.removeAfter : 8000;
    const closeNotification = useSetAtom(closeNotificationAtom);
    const hideNotification = useSetAtom(hideNotificationAtom);
    const removeNotification = useSetAtom(removeNotificationAtom);
    const markRead = useSetAtom(markReadAtom);
    const setTimelineHighlight = useSetAtom(timelineHighlightAtom);
    const variant = props.variant ?? "toast";
    const { goToContent } = useTabNavigate();

    // Resolve the trigger user and the source content so the header can read
    // "… from: <username> in <content label>". Queries are disabled when the
    // ref is absent and cached, so non-mention notifications cost nothing.
    const { data: authorUser } = useContentById<IUser>(author);
    const { data: sourceContent } = useContentById<IValues>(source?.contentId);

    // Stable header template; the dynamic parts are T variables so the
    // translation key never changes (no missing-key churn).
    const titleReplace = React.useMemo(() => ({
        "$author$": authorUser?.realName || authorUser?.username || author || "",
        "$content$": (sourceContent && getLabel(sourceContent)) || source?.contentId || "",
    }), [authorUser, author, sourceContent, source]);

    // Resolve any herp-expressions in the body (e.g. {{mention(hid;name)}} → @name)
    // and trim it to a short excerpt. User content, so it is rendered verbatim
    // (not run through the translation lookup).
    const excerpt = React.useMemo(() => {
        let text = message;
        try { text = String(resolveExpressions(message, {})); } catch { /* keep raw */ }
        text = text.trim();
        return text.length > MESSAGE_EXCERPT_LENGTH
            ? `${text.slice(0, MESSAGE_EXCERPT_LENGTH)}…`
            : text;
    }, [message]);

    // hide and closes the notification — for server-backed ones this also
    // dismisses them on the server (soft delete → cleared for the whole role).
    const close = () => {
        if (serverId) {
            Axios.delete(`${Config.backend_uri}/notifications/${serverId}`).catch(() => { /* best-effort */ });
        }
        closeNotification(id);
    }

    // The per-item delete button removes the notification from the stack
    // entirely (not just moving it to history) and soft-deletes it server-side.
    const deleteSelf = () => {
        if (serverId) {
            Axios.delete(`${Config.backend_uri}/notifications/${serverId}`).catch(() => { /* best-effort */ });
        }
        removeNotification(id);
    }

    // only hides the notification when actions are available
    const hide = React.useCallback(() => {
        if (actions) {
            hideNotification(id);
            return;
        }
        closeNotification(id);
    }, [actions, closeNotification, hideNotification, id]);

    // Handle remove after a timeout
    React.useEffect(() => {
        if (typeof removeAfter === "number") {
            const timeout= setTimeout(() => {
                    hide();
            }, removeAfter);

            return () => {
                if (timeout) {
                    clearTimeout(timeout);
                }
            }
        }
    }, [hide, removeAfter]);

    // Mark read locally and (for server-backed) on the server.
    const markReadNow = React.useCallback(() => {
        if (!unread) return;
        if (serverId) {
            Axios.patch(`${Config.backend_uri}/notifications/${serverId}/read`, { read: true }).catch(() => { /* best-effort */ });
        }
        markRead(id);
    }, [unread, serverId, id, markRead]);

    // In the toast bar, hovering a notification marks it read (the popover marks
    // read on open instead, so no hover-read there).
    const onMouseEnter = () => {
        if (variant === "toast") markReadNow();
    };

    const onMouseLeave = (e: React.MouseEvent) => {
        if (removeAfter === "hovered" && !hidden) {
            hide();
        }
    }

    // Whether the notification deep-links somewhere (has a source content).
    const hasSource = !!source?.contentId;

    // Mark read (server-backed), open the source content in its canonical view
    // (menu-less — the entity's default menu/display is resolved), then hide.
    const openSource = React.useCallback(() => {
        markReadNow();
        if (source?.contentId) {
            // Flag the target entry (e.g. the comment) so the timeline scrolls
            // to and flashes it once it renders.
            if (source.elementId) setTimelineHighlight(source.elementId);
            goToContent(source.contentId);
        }
        hide();
    }, [markReadNow, source, goToContent, hide, setTimelineHighlight]);

    const onMessageClick = (e: React.MouseEvent) => {
        if (props.onClick) {
            props.onClick(id, close);
            return
        }
        openSource();
    }

    const dateFormatter = (d: Date): string => {
        const c: Date = new Date();
        const diff = Math.round((c.getTime() - d.getTime()) / 1000 / 60);
        if (diff > 59) {
            return formatRelative(d, c);
        }
        
        if (diff <= 1) {
            return t("just now")
        }

        return t("$minutes$ minutes ago", {"$minutes$": diff})
    }


    return   <Alert 
                severity={severity} 
                onClose={removeAfter !== "action" && !hidden ? (e?: React.SyntheticEvent) => { e?.stopPropagation(); hide(); } : undefined}
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
                onClick={onMessageClick}
                sx={{
                    margin: 1,
                    position: "relative",
                    "&:hover .notif-delete": { opacity: 1 },
                }}
            >
                <IconButton
                    className="notif-delete"
                    size="small"
                    aria-label="delete notification"
                    onClick={(e) => { e.stopPropagation(); deleteSelf(); }}
                    sx={{
                        position: "absolute",
                        top: 2,
                        left: 2,
                        padding: "2px",
                        opacity: 0,
                        transition: "opacity 0.15s",
                    }}
                >
                    <DeleteOutlineIcon sx={{ fontSize: "0.9rem" }} />
                </IconButton>
                {unread && <Box sx={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: 9,
                    height: 9,
                    borderRadius: "50%",
                    bgcolor: "primary.main",
                }} />}
                {title && <AlertTitle sx={{ ml: 2 }}><T replace={titleReplace}>{title}</T></AlertTitle>}

                {hidden && <Box 
                    sx={{
                        position: "absolute",
                        top: 1,
                        right: 5,
                        fontSize: "0.7rem"
                     }}
                >{dateFormatter(date)}</Box>}
                <div>{excerpt}</div>
                {actions && !closed && <Box>
                    {actions.map(action => <Button key={action.label} variant="text" onClick={() => { action.onClick(id, close)}}><T>{action.label}</T></Button>)}
                </Box>}
                {!actions && hasSource && <Box>
                    <Button variant="text" onClick={(e) => { e.stopPropagation(); openSource(); }}><T>Go to mention</T></Button>
                </Box>}
            </Alert>

}