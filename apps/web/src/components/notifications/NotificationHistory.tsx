import { Divider, Grow, Typography } from "@mui/material";
import { Box } from "@mui/system";
import T from "../translation/Translation";
import { useAtomValue } from "jotai";
import { notificationsAtom } from "./NotificationContext";
import NotificationMessage from "./NotificationMessage";

export default function NotificationHistory () {
    const notifications = useAtomValue(notificationsAtom);
    const numberOfLastNotificationsToDisplay: number = 5;

    const notClosed = notifications.filter(notification => !notification.closed);
    const closed = notifications.filter(notification => notification.closed).sort((a, b) => a.modified >= b.modified ? -1 : 1);


    return <Box sx={{width: 350}}>
         {notClosed.length > 0 && <>
            <Box sx={{p: 3, pb: 0}}><Typography variant="button"><T>This notifications needs action</T></Typography></Box>
            {notClosed.map(notification => 
                <Grow key={notification.id} in={!notification.closed} unmountOnExit>
                <div>
                    <NotificationMessage {...notification} />
                </div>
                </Grow>
            )}
        </>}

        {closed.length > 0 && notClosed.length > 0 && <Divider />}

        {closed.length > 0 && <>
            <Box sx={{p: 3, pb: 0}}><Typography variant="button"><T>Last notifications</T></Typography></Box>
            {closed.slice(0, numberOfLastNotificationsToDisplay).map(notification => 
                <NotificationMessage key={notification.id} {...notification} />
            )}
        </>}
        

        {closed.length === 0 && notClosed.length === 0 && <Box sx={{p: 3}}><Typography><T>No Notifications here</T></Typography></Box>}
    </Box>
}