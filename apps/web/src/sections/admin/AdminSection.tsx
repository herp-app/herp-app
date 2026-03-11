import { Box, Button, Typography } from "@mui/material";
import { useNotificationDispatch } from "../../components/notifications/NotificationContext";
import { useSystemLogMessage } from "../../components/systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../components/systemLogMessages/utils";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";


type Props = {

}

const AdminSection= (props: Props) => {
    const notify = useNotificationDispatch();
    const { addMessage } = useSystemLogMessage();

    return <Section>
        <SectionHeader
            title="Administration"
            subtitle="Welcome!"
        />
        <SectionContent>
            <Typography variant="h5" component="h2"  gutterBottom>
                Trigger some example notifications
            </Typography>
            <Box display="flex" gap={1}>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { message: "Simple Notification"}}) }}>Success</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "Operation not allowed", message: "I warn you dont do this!!!!", severity: "warning", removeAfter: "hovered"}}) }}>Warning</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "No Connection", message: "We lost connection to the server...", severity: "error", removeAfter: "clicked"}}) }}>Error</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "Pleas help", message: "we need a decision...", severity: "info", actions: [{label: "Left", onClick: (id, close) => { close(); }}, {label: "Right", onClick: (id, close) => {close(); }}]}}) }}>Action</Button>
            </Box>

            <Typography variant="h5" component="h2" gutterBottom sx={{ mt: 4 }}>
                Trigger some example system log messages
            </Typography>
            <Box display="flex" gap={1}>
                <Button variant="contained" color="error" onClick={() => { addMessage({ id: randomId(), message: "Something went wrong!", category: "administration", variant: "error", readableOnUi: true, source: "client", timestamp: new Date().toISOString() }, true) }}>Error</Button>
                <Button variant="contained" color="warning" onClick={() => { addMessage({ id: randomId(), message: "Careful, this might cause issues.", category: "administration", variant: "warning", readableOnUi: true, source: "client", timestamp: new Date().toISOString() }, true) }}>Warning</Button>
                <Button variant="contained" color="info" onClick={() => { addMessage({ id: randomId(), message: "Just so you know, something happened.", category: "administration", variant: "info", readableOnUi: true, source: "client", timestamp: new Date().toISOString() }, true) }}>Info</Button>
                <Button variant="contained" color="success" onClick={() => { addMessage({ id: randomId(), message: "Operation completed successfully.", category: "administration", variant: "log", readableOnUi: true, source: "client", timestamp: new Date().toISOString() }, true) }}>Log</Button>
            </Box>
        </SectionContent>

    </Section>;

}

export default AdminSection;
