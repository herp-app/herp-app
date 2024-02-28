import { Box, Button, Typography } from "@mui/material";
import { useNotificationDispatch } from "../../components/notifications/NotificationContext";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";


type Props = {

}

const AdminSection= (props: Props) => {
    const notify = useNotificationDispatch();

    return <Section>
        <SectionHeader
            title="Administration"
            subtitle="Welcome!"
        />
        <SectionContent>
            <Typography variant="h5" component="h2"  gutterBottom>
                Trigger some example notifications
            </Typography>
            <Box display="flex">
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { message: "Simple Notification"}}) }}>Success</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "Operation not allowed", message: "I warn you dont do this!!!!", severity: "warning", removeAfter: "hovered"}}) }}>Warning</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "No Connection", message: "We lost connection to the server...", severity: "error", removeAfter: "clicked"}}) }}>Error</Button>
                <Button variant="contained" onClick={() => { notify({type: "NEW", notification: { title: "Pleas help", message: "we need a decision...", severity: "info", actions: [{label: "Left", onClick: (id, close) => { console.log("Number", id); close(); }}, {label: "Right", onClick: (id, close) => {close(); }}]}}) }}>Action</Button>
            </Box>
        </SectionContent>
        
    </Section>;

}

export default AdminSection;
