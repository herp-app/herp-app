import * as React from "react";
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Text,
    TextField,
    Stack,
} from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Dialog: buttons that open each kind — a confirmation
 * (alertdialog: only the buttons close it), a small form (xs, full width) whose name field gets the
 * focus on open (`initialFocus`) with its text selected once the dialog is in (`onOpenChangeComplete`), a long text that scrolls
 * between dividers (md), a full-screen dialog, and a dialog kept mounted (`keepMounted`) whose
 * counter keeps its count while the dialog is closed. The note shows how the last dialog was closed.
 */

type Kind = "confirm" | "form" | "long" | "fullScreen" | "kept";

/** A counter that loses its count when it is unmounted. */
function KeptCounter() {
    const [count, setCount] = React.useState(0);
    return <Button variant="outlined" onClick={() => setCount((value) => value + 1)}>{`Clicked ${count} times`}</Button>;
}

export function DialogSection() {
    const [open, setOpen] = React.useState<Kind | null>(null);
    const [last, setLast] = React.useState("–");
    const nameField = React.useRef<HTMLInputElement>(null);
    const close = (how: string) => {
        setOpen(null);
        setLast(how);
    };
    const onClose = (_event: Event, reason: string) => close(reason);

    return (
        <TileGroup title="Kinds">
            <TileGrid>
                <Tile name="Confirmation (alertdialog)" note={`Closed by: ${last}`}>
                    <Button variant="outlined" color="error" onClick={() => setOpen("confirm")}>Delete…</Button>
                </Tile>
                <Tile name="Form (xs, fullWidth, initialFocus)">
                    <Button variant="outlined" onClick={() => setOpen("form")}>Rename…</Button>
                </Tile>
                <Tile name="Long content (md, dividers)">
                    <Button variant="outlined" onClick={() => setOpen("long")}>Terms…</Button>
                </Tile>
                <Tile name="Full screen">
                    <Button variant="outlined" onClick={() => setOpen("fullScreen")}>Preview…</Button>
                </Tile>
                <Tile name="Kept mounted (keepMounted)" note="The count stays after closing">
                    <Button variant="outlined" onClick={() => setOpen("kept")}>Counter…</Button>
                </Tile>
            </TileGrid>

            <Dialog role="alertdialog" open={open === "confirm"} onClose={onClose} maxWidth="xs">
                <DialogTitle>Delete this order?</DialogTitle>
                <DialogContent>
                    <DialogContentText>Order 2026-0142 and its 4 positions are deleted. This cannot be undone.</DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => close("Cancel")}>Cancel</Button>
                    <Button variant="contained" color="error" onClick={() => close("Delete")}>Delete</Button>
                </DialogActions>
            </Dialog>

            <Dialog
                open={open === "form"}
                onClose={onClose}
                maxWidth="xs"
                fullWidth
                initialFocus={nameField}
                onOpenChangeComplete={(isOpen) => { if (isOpen) nameField.current?.select(); }}
            >
                <DialogTitle>Rename layout</DialogTitle>
                <DialogContent>
                    <Stack spacing={2}>
                        <DialogContentText>The name shows in the menu and in the tab.</DialogContentText>
                        <TextField ref={nameField} label="Name" defaultValue="Customer detail" />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => close("Cancel")}>Cancel</Button>
                    <Button variant="contained" onClick={() => close("Save")}>Save</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={open === "long"} onClose={onClose} maxWidth="md" fullWidth>
                <DialogTitle>Terms of delivery</DialogTitle>
                <DialogContent dividers>
                    <Stack spacing={2}>
                        {Array.from({ length: 12 }, (_, index) => (
                            <Text key={index}>
                                {index + 1}. Deliveries are made within the agreed time. Delays caused by force majeure
                                extend the delivery time accordingly. Partial deliveries are allowed if they are reasonable
                                for the customer.
                            </Text>
                        ))}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button variant="contained" onClick={() => close("OK")}>OK</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={open === "kept"} onClose={onClose} maxWidth="xs" fullWidth keepMounted>
                <DialogTitle>Kept mounted</DialogTitle>
                <DialogContent>
                    <KeptCounter />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => close("Close")}>Close</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={open === "fullScreen"} onClose={onClose} fullScreen>
                <DialogTitle>Print preview</DialogTitle>
                <DialogContent dividers>
                    <Text color="muted">The document fills the window.</Text>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => close("Close")}>Close</Button>
                </DialogActions>
            </Dialog>
        </TileGroup>
    );
}
