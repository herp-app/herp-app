import * as React from "react";
import { Alert, AlertTitle, Button, Icon, Stack } from "../../src";
import { TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Alert: the four severities in the standard and the outlined
 * variant, with a title, with a close button (closing hides it, "Show again" brings it back), with an
 * action button, with an own icon and without one, and a long message that wraps.
 */

export function AlertSection() {
    const [closed, setClosed] = React.useState(false);
    return (
        <>
            <TileGroup title="Standard">
                <Stack spacing={1}>
                    <Alert severity="success">The order was saved.</Alert>
                    <Alert severity="info">This record is shared with 3 people.</Alert>
                    <Alert severity="warning">The server is not reachable. Changes are kept until it is back.</Alert>
                    <Alert severity="error">The invoice could not be sent.</Alert>
                </Stack>
            </TileGroup>
            <TileGroup title="Outlined">
                <Stack spacing={1}>
                    <Alert severity="success" variant="outlined">The order was saved.</Alert>
                    <Alert severity="info" variant="outlined">This record is shared with 3 people.</Alert>
                    <Alert severity="warning" variant="outlined">This layout is still a draft.</Alert>
                    <Alert severity="error" variant="outlined">The invoice could not be sent.</Alert>
                </Stack>
            </TileGroup>
            <TileGroup title="Title, close, action, icon">
                <Stack spacing={1}>
                    <Alert severity="error">
                        <AlertTitle>Import failed</AlertTitle>
                        Row 12 has no customer number. Fix the file and import it again.
                    </Alert>
                    {closed
                        ? <div><Button size="small" variant="outlined" onClick={() => setClosed(false)}>Show again</Button></div>
                        : <Alert severity="info" onClose={() => setClosed(true)}>A new version of herp is ready.</Alert>}
                    <Alert severity="warning" action={<Button size="small" color="inherit">Reload</Button>}>
                        Someone else changed this record.
                    </Alert>
                    <Alert severity="info" icon={<Icon name="lightbulb_outline" size="md" />}>Tip: press Ctrl + K to search.</Alert>
                    <Alert severity="success" icon={false}>No icon.</Alert>
                    <Alert severity="info">
                        A long message wraps below itself and keeps the icon on the first line: the import of 1,240
                        contacts runs in the background, you can keep working and will get a notification when it is done.
                    </Alert>
                </Stack>
            </TileGroup>
        </>
    );
}
