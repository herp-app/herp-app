import { useState } from "react";
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Typography } from "@mui/material";
import { useSetAtom } from "jotai";
import { addNotificationAtom } from "../../components/notifications/NotificationContext";
import { useSystemLogMessage } from "../../components/systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../components/systemLogMessages/utils";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { DESIGNER_TEST_CASES } from "./designerTest";


type Props = {

}

const AdminSection= (props: Props) => {
    const notify = useSetAtom(addNotificationAtom);
    const { addMessage } = useSystemLogMessage();
    const [designerCaseId, setDesignerCaseId] = useState<string>("");
    const SelectedCase = DESIGNER_TEST_CASES.find((c) => c.id === designerCaseId)?.Component;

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
                <Button variant="contained" onClick={() => { notify({ message: "Simple Notification"}) }}>Success</Button>
                <Button variant="contained" onClick={() => { notify({ title: "Operation not allowed", message: "I warn you dont do this!!!!", severity: "warning", removeAfter: "hovered"}) }}>Warning</Button>
                <Button variant="contained" onClick={() => { notify({ title: "No Connection", message: "We lost connection to the server...", severity: "error", removeAfter: "clicked"}) }}>Error</Button>
                <Button variant="contained" onClick={() => { notify({ title: "Pleas help", message: "we need a decision...", severity: "info", actions: [{label: "Left", onClick: (id, close) => { close(); }}, {label: "Right", onClick: (id, close) => {close(); }}]}) }}>Action</Button>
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

            <Typography variant="h5" component="h2" gutterBottom sx={{ mt: 4 }}>
                Designer Test
            </Typography>
            <Box display="flex" flexDirection="column" gap={2}>
                <FormControl size="small" sx={{ maxWidth: 480 }}>
                    <InputLabel>Test case</InputLabel>
                    <Select
                        label="Test case"
                        value={designerCaseId}
                        onChange={(e) => setDesignerCaseId(String(e.target.value))}
                    >
                        <MenuItem value=""><em>— pick a case —</em></MenuItem>
                        {DESIGNER_TEST_CASES.map((c) => (
                            <MenuItem key={c.id} value={c.id}>{c.label}</MenuItem>
                        ))}
                    </Select>
                </FormControl>
                {SelectedCase ? <SelectedCase /> : null}
            </Box>
        </SectionContent>

    </Section>;

}

export default AdminSection;
