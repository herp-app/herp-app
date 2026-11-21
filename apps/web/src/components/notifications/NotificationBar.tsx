import { Slide } from "@mui/material";
import NotificationMessage from "./NotificationMessage";
import { useAtomValue } from "jotai";
import { notificationsAtom } from "./NotificationContext";
import { Box } from "@mui/system";

/**
 * @file The toast stack of notifications at the top right: each one slides in as a
 * NotificationMessage and out again once it is hidden.
 */

export default function NotificationBar () {
    const notifications = useAtomValue(notificationsAtom);

    return <Box
            sx={{
                position: "absolute",
                top: 70,
                right: 10,
                zIndex: 1400,
                minWidth: 350,
                maxHeight: "60vh",
                overflowY: "auto",
                overflowX: "hidden",
                '& > * + *': {
                    marginTop: 2,
                  },
            }}
        >
        
        {notifications.map(notification =>
            <Slide key={notification.id} direction="left" in={!notification.hidden} mountOnEnter unmountOnExit>
                <Box>
                    <NotificationMessage {...notification} />
                </Box>
            </Slide>
        )}
    </Box>;
} 