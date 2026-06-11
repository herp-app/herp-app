import { Button, Divider, Grow, Typography } from "@mui/material";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import { Box } from "@mui/system";
import Axios from "axios";
import T from "../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { clearAllNotificationsAtom, notificationsAtom } from "./NotificationContext";
import NotificationMessage from "./NotificationMessage";
import Config from "../../Config";

export default function NotificationHistory () {
    const notifications = useAtomValue(notificationsAtom);
    const clearAll = useSetAtom(clearAllNotificationsAtom);
    const numberOfLastNotificationsToDisplay: number = 5;

    const notClosed = notifications.filter(notification => !notification.closed);
    const closed = notifications.filter(notification => notification.closed).sort((a, b) => a.modified >= b.modified ? -1 : 1);

    // Delete every notification — server-backed ones are soft-deleted on the
    // backend (role-wide), then the whole list is cleared locally.
    const handleDeleteAll = () => {
        notifications.forEach((n) => {
            if (n.serverId) {
                Axios.delete(`${Config.backend_uri}/notifications/${n.serverId}`).catch(() => { /* best-effort */ });
            }
        });
        clearAll();
    };


    return <Box sx={{width: 525}}>
         {notClosed.length > 0 && <>
            <Box sx={{p: 3, pb: 0}}><Typography variant="button"><T>This notifications needs action</T></Typography></Box>
            {notClosed.map(notification => 
                <Grow key={notification.id} in={!notification.closed} unmountOnExit>
                <div>
                    <NotificationMessage {...notification} variant="history" />
                </div>
                </Grow>
            )}
        </>}

        {closed.length > 0 && notClosed.length > 0 && <Divider />}

        {closed.length > 0 && <>
            <Box sx={{p: 3, pb: 0, display: "flex", alignItems: "center", justifyContent: "space-between"}}>
                <Typography variant="button"><T>Last notifications</T></Typography>
                {notifications.length > 0 && (
                    <Button
                        size="small"
                        color="inherit"
                        startIcon={<DeleteSweepIcon fontSize="small" />}
                        onClick={handleDeleteAll}
                    >
                        <T>Delete all</T>
                    </Button>
                )}
            </Box>
            {closed.slice(0, numberOfLastNotificationsToDisplay).map(notification =>
                <NotificationMessage key={notification.id} {...notification} variant="history" />
            )}
        </>}


        {closed.length === 0 && notClosed.length === 0 && <Box sx={{p: 3}}><Typography><T>No Notifications here</T></Typography></Box>}
    </Box>
}