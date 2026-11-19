import type { INotificationInstance } from "herp-types";
import { Button, IconButton } from "@mui/material";
import { Alert, AlertTitle } from '@mui/material';
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import React from "react";
import T from "../translation/Translation";
import { Box } from "@mui/system";
import useNotificationContent from "./useNotificationContent";

/**
 * @file A notification as a toast (MUI Alert, not yet on herp-ui): title, excerpt, actions or a link
 * to its source, a delete button and the unread dot; hidden after `removeAfter`, marked read on hover.
 * The logic is shared with the inbox rows through useNotificationContent.
 */

export default function NotificationMessage(props: INotificationInstance) {
    const {id, severity, title, actions, hidden, closed} = props;
    const removeAfter = props.removeAfter ? props.removeAfter : 8000;
    const { unread, titleReplace, excerpt, dateLabel, hasSource, close, deleteSelf, hide, markReadNow, openSource } =
        useNotificationContent(props);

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

    // Hovering a toast marks it read (in the inbox, opening a row does).
    const onMouseEnter = () => {
        markReadNow();
    };

    const onMessageClick = (e: React.MouseEvent) => {
        if (props.onClick) {
            props.onClick(id, close);
            return
        }
        openSource();
    }

    return   <Alert 
                severity={severity} 
                onClose={removeAfter !== "action" && !hidden ? (e?: React.SyntheticEvent) => { e?.stopPropagation(); hide(); } : undefined}
                onMouseEnter={onMouseEnter}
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
                >{dateLabel}</Box>}
                <div>{excerpt}</div>
                {actions && !closed && <Box>
                    {actions.map(action => <Button key={action.label} variant="text" onClick={() => { action.onClick(id, close)}}><T>{action.label}</T></Button>)}
                </Box>}
                {!actions && hasSource && <Box>
                    <Button variant="text" onClick={(e) => { e.stopPropagation(); openSource(); }}><T>Go to mention</T></Button>
                </Box>}
            </Alert>

}