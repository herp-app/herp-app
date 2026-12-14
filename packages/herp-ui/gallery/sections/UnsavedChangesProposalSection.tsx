import * as React from "react";
import {
    Alert,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Icon,
    Text,
} from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./UnsavedChangesProposalSection.module.css";

/**
 * @file Gallery proposal (designer, 2026-12-04): one question before unsaved work is lost. Today
 * closing a tab drops a form's changes and the records open in its record column without asking;
 * leaving a form inside its tab asks "Are you sure to exit this form?" with No / Yes, which can
 * neither save nor say what is lost. Proposed: closing a tab, leaving the page in it, or closing the
 * record column asks "Save changes?", names each unsaved record (the page's record and the ones open
 * in its column), each with a tick (designer, 2026-12-04: deselect what should not be kept), and
 * offers Save (the ticked ones, the column's records first, so a new customer is set in the order
 * before the order is saved), Don't save and Cancel. A record stacked on another one in the column
 * (a new address of the new customer) belongs to it: unticking the one below unticks and locks it.
 * Nothing ticked leaves only Don't save. A save that fails keeps the tab and
 * brings the failing record to the front with its error. With another person in the shared session
 * nothing asks (the changes stay in the session), as today. Kit parts only; nothing is saved.
 */

/** One unsaved record the question names. */
interface Unsaved {
    icon: string;
    title: string;
    detail: string;
    /** Title of the record this one was opened on in the column; it is kept only together with it. */
    on?: string;
}

const ORDER: Unsaved = { icon: "receipt_long", title: "Order 4711", detail: "2 fields changed" };
const NEW_CUSTOMER: Unsaved = { icon: "person_add", title: "New customer", detail: "not created yet, in the column" };
const NEW_ADDRESS: Unsaved = { icon: "add_location_alt", title: "New address", detail: "not created yet, for the new customer", on: "New customer" };

/** Whether `item` can be kept with the ticks in `ticked`: the records it was opened on are kept too. */
function keepable(item: Unsaved, items: ReadonlyArray<Unsaved>, ticked: ReadonlySet<string>): boolean {
    const parent = item.on ? items.find((other) => other.title === item.on) : undefined;
    return !parent || (ticked.has(parent.title) && keepable(parent, items, ticked));
}

/** The question itself: what is unsaved, each with a tick, then Cancel · Don't save · Save. */
function SaveQuestion({ open, items, onAnswer }: { open: boolean; items: ReadonlyArray<Unsaved>; onAnswer: (answer: string) => void }) {
    const [ticked, setTicked] = React.useState<ReadonlySet<string>>(() => new Set(items.map((item) => item.title)));
    // Every opening starts with all records ticked.
    React.useEffect(() => {
        if (open) setTicked(new Set(items.map((item) => item.title)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);
    const kept = items.filter((item) => ticked.has(item.title) && keepable(item, items, ticked));
    const toggle = (title: string, on: boolean) => setTicked((current) => {
        const next = new Set(current);
        if (on) next.add(title);
        else next.delete(title);
        return next;
    });
    const single = items.length === 1;
    const dropped = items.length - kept.length;
    return (
        <Dialog role="alertdialog" open={open} maxWidth="xs" fullWidth>
            <DialogTitle>Save changes?</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {single ? "This is not saved yet:" : `These ${items.length} records are not saved yet. Untick what you do not want to keep:`}
                </DialogContentText>
                <ul className={styles.list}>
                    {items.map((item) => {
                        const locked = !keepable(item, items, ticked);
                        return (
                            <li key={item.title} className={styles.item} data-nested={item.on ? "" : undefined}>
                                {!single && (
                                    <Checkbox
                                        checked={ticked.has(item.title) && !locked}
                                        disabled={locked}
                                        onCheckedChange={(on) => toggle(item.title, on)}
                                        aria-label={`Keep ${item.title}`}
                                    />
                                )}
                                <Icon name={item.icon} size="md" className={styles.icon} />
                                <span>
                                    <Text variant="bodyStrong" component="span">{item.title}</Text>
                                    <Text variant="caption" color="muted" component="span" className={styles.detail}>
                                        {locked ? `only together with ${item.on}` : item.detail}
                                    </Text>
                                </span>
                            </li>
                        );
                    })}
                </ul>
                {!single && <Text variant="caption" color="muted">The ticked records are saved, the ones in the column first, so they are set in the order.</Text>}
            </DialogContent>
            <DialogActions>
                <Button onClick={() => onAnswer("Cancel: nothing closes, nothing is lost.")}>Cancel</Button>
                <Button color="error" onClick={() => onAnswer("Don't save: all changes are dropped and the tab closes.")}>Don't save</Button>
                <Button
                    variant="contained"
                    disabled={kept.length === 0}
                    onClick={() => onAnswer(single
                        ? "Save: saved, the tab closes."
                        : `Save: ${kept.map((item) => item.title).join(", ")} saved${dropped > 0 ? `, ${dropped} dropped` : ""}; the tab closes.`)}
                >
                    {single || dropped === 0 ? "Save" : `Save ${kept.length}`}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/** A tile with the action that triggers the question and what the answer did. */
function Case({ name, trigger, items }: { name: string; trigger: string; items: ReadonlyArray<Unsaved> }) {
    const [open, setOpen] = React.useState(false);
    const [note, setNote] = React.useState("–");
    return (
        <Tile name={name} note={note}>
            <Button variant="outlined" startIcon={<Icon name="close" size="md" />} onClick={() => setOpen(true)}>{trigger}</Button>
            <SaveQuestion open={open} items={items} onAnswer={(answer) => { setOpen(false); setNote(answer); }} />
        </Tile>
    );
}

export function UnsavedChangesProposalSection() {
    return (
        <>
            <TileGroup title="Today (for comparison)">
                <TileGrid>
                    <Tile name="Leaving a form inside its tab">
                        <div className={styles.today}>
                            <Text variant="bodyStrong">Unsaved changes</Text>
                            <Text>Are you sure to exit this form?</Text>
                            <div className={styles.todayButtons}><Button size="small">No</Button><Button size="small">Yes</Button></div>
                        </div>
                    </Tile>
                    <Tile name="Closing a tab">
                        <Text color="muted">Nothing asks: the order's changes and a new customer in the column are lost.</Text>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Proposal · one question, names what is unsaved, can save (chosen 2026-12-04, built)">
                <TileGrid>
                    <Case name="Order changed, tab closed" trigger="Close tab “Order 4711”" items={[ORDER]} />
                    <Case name="New customer in the column, tab closed" trigger="Close tab “Order 4711”" items={[NEW_CUSTOMER]} />
                    <Case name="Order and two new records, tab closed" trigger="Close tab “Order 4711”" items={[ORDER, NEW_CUSTOMER, NEW_ADDRESS]} />
                    <Case name="New customer, column closed with ×" trigger="Close the column" items={[NEW_CUSTOMER]} />
                    <Case name="Order changed, another page opened in the tab" trigger="Open “Orders” in this tab" items={[ORDER]} />
                </TileGrid>
            </TileGroup>
            <TileGroup title="When Save fails, and when nothing asks">
                <TileGrid>
                    <Tile name="Save fails (a required field is empty)">
                        <Alert severity="error">New customer could not be saved: Name is required. The tab stays open, the column shows the new customer with the field marked.</Alert>
                    </Tile>
                    <Tile name="Someone else is in the shared session">
                        <Text color="muted">No question: the changes stay in the shared session (as today).</Text>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
