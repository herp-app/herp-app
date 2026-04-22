import type { INotificationInstance } from "herp-types";
import { Button } from "@mui/material";
import { Alert, AlertTitle } from '@mui/material';
import React from "react";
import { useSetAtom } from "jotai";
import { closeNotificationAtom, hideNotificationAtom } from "./NotificationContext";
import formatRelative from 'date-fns/formatRelative'
import T, { useT } from "../translation/Translation";
import { Box } from "@mui/system";

type Props = {
    
} & INotificationInstance;

export default function NotificationMessage(props: Props) {
    const t = useT();
    const {id, message, severity, title, actions, hidden, closed, date} = props;
    const removeAfter = props.removeAfter ? props.removeAfter : 8000;
    const closeNotification = useSetAtom(closeNotificationAtom);
    const hideNotification = useSetAtom(hideNotificationAtom);

    // hide and closes the notification
    const close = () => {
        closeNotification(id);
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

    const onMouseLeave = (e: React.MouseEvent) => {
        if (removeAfter === "hovered" && !hidden) {
            hide();
        }
    } 

    const onMessageClick = (e: React.MouseEvent) => {
        if (props.onClick) {
            props.onClick(id, close);
            return
        }
        hide();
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
                onClose={removeAfter !== "action" && !hidden ? hide : undefined}
                onMouseLeave={onMouseLeave}
                onClick={onMessageClick}
                sx={{
                    margin: 1,
                    position: "relative",
                }}
            >
                {title && <AlertTitle><T>{title}</T></AlertTitle>}

                {hidden && <Box 
                    sx={{
                        position: "absolute",
                        top: 1,
                        right: 5,
                        fontSize: "0.7rem"
                     }}
                >{dateFormatter(date)}</Box>}
                <div><T>{message}</T></div>
                {actions && !closed && <Box>
                    {actions.map(action => <Button key={action.label} variant="text" onClick={() => { action.onClick(id, close)}}><T>{action.label}</T></Button>)}
                </Box>}
            </Alert>

}