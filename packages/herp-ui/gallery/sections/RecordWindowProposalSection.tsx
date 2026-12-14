import * as React from "react";
import {
    Alert,
    Button,
    Icon,
    IconButton,
    Stack,
    Text,
    TextField,
    Tooltip,
} from "../../src";
import { TileGroup } from "../Tile";
import styles from "./RecordWindowProposalSection.module.css";

/**
 * @file Gallery proposal (designer, 2026-11-25): where a record opens from a form. One scenario in a
 * small app frame, clickable: on order 4711, "+" at the customer field creates a new customer, whose
 * form creates a new billing address on top (two levels); "Save" hands the new record back to the
 * field below. With a customer chosen, the eye opens it to look at. Five versions of the same frame:
 * today (centred windows stacked on each other), A a sheet from the right (one panel, the levels as
 * a breadcrumb inside it), B a split (the record in a second pane next to the order), C a tab group
 * (each record its own tab, grouped under the order) and D the mix the discussion arrived at (create
 * in a sheet, look at in a split). B needs a way back ("Use as customer of order 4711"), because a
 * pane of its own does not know which field waits for it. C answers its weak points (designer,
 * 2026-11-26): each tab knows the field that opened it, so Save fills the field, closes the tab and
 * brings the origin back; the field says in which tab its record is being made; each tab names its
 * origin with a link back; one tab per record, a foldable group, and closing the order asks and
 * closes its group. E (designer, 2026-12-04: "edit in both views") docks the record as a column
 * beside the order: both stay editable, the column knows its field (Save fills it), deeper levels
 * are a breadcrumb inside it, and the page's sidebar folds to its strip while the column is open.
 * Plain markup and kit
 * parts, no app code; nothing is saved.
 */

/** How a record opens: centred window, sheet from the right, second pane, tab of a group, docked column. */
type OpenStyle = "dialog" | "sheet" | "split" | "tab" | "dock";

/** One open record: a new customer, a new address on top of it, a customer to look at, or a customer just saved. */
type Layer = "newCustomer" | "newAddress" | "viewCustomer" | "savedCustomer";

const CUSTOMER = "K-2093 · Druckerei Neumann";
const ADDRESS = "Hafenstraße 12, 04109 Leipzig";

const LAYER_TITLE: Readonly<Record<Layer, string>> = {
    newCustomer: "New customer",
    newAddress: "New address",
    viewCustomer: "Druckerei Neumann",
    savedCustomer: "Druckerei Neumann",
};

const LAYER_ICON: Readonly<Record<Layer, string>> = {
    newCustomer: "person_add",
    newAddress: "add_location_alt",
    viewCustomer: "person",
    savedCustomer: "person",
};

interface FlowState {
    /** Open records, the last one on top / active. Empty = only the order. */
    layers: Layer[];
    /** The order's customer field. */
    customer: string | null;
    /** The billing address field of the new customer form. */
    address: string | null;
    /** Tab style only: which tab of the group is in front, -1 = the order. */
    activeTab: number;
    /** What happened last, shown below the frame. */
    note: string;
    /** Tab style only: the group folded into its label. */
    groupCollapsed: boolean;
    /** Tab style only: closing the order asks first while records of its group are open. */
    confirmClose: boolean;
    /** Tab style only: the order and its group were closed. */
    orderClosed: boolean;
}

const INITIAL: FlowState = {
    layers: [], customer: null, address: null, activeTab: -1, note: "Click + at the customer field.",
    groupCollapsed: false, confirmClose: false, orderClosed: false,
};

/** Tab style: drop the given records' tabs; the one in front falls back to `fallback` (or the order). */
function withoutTabs(s: FlowState, drop: ReadonlyArray<Layer>, fallback: Layer | null, note: string): FlowState {
    const layers = s.layers.filter((l) => !drop.includes(l));
    return { ...s, layers, activeTab: fallback ? layers.indexOf(fallback) : -1, note };
}

/**
 * The scenario's state and steps. Windows and sheets hand a saved record back by themselves; so does
 * the tab group, because each tab knows the field that opened it (its origin). Only the split needs
 * "Use as customer".
 */
function useFlow(createStyle: OpenStyle) {
    const [state, setState] = React.useState<FlowState>(INITIAL);
    const tabs = createStyle === "tab";
    const returns = createStyle !== "split";
    const top = state.layers[state.layers.length - 1];

    const open = (layer: Layer, style: OpenStyle, note: string) => setState((s) => {
        // A tab group keeps one tab per record: a second click brings it to the front.
        if (style === "tab" && s.layers.includes(layer)) {
            return { ...s, activeTab: s.layers.indexOf(layer), groupCollapsed: false, note: "Already open: its tab is brought to the front." };
        }
        // A pane or a window opened from the order starts afresh; a sheet, a stack or a group grows.
        const fromOrder = layer === "newCustomer" || layer === "viewCustomer";
        const layers = fromOrder && style !== "tab" ? [layer] : [...s.layers, layer];
        return { ...s, layers, activeTab: layers.length - 1, groupCollapsed: false, note };
    });
    const back = () => setState((s) => {
        const layers = s.layers.slice(0, -1);
        return { ...s, layers, activeTab: layers.length - 1, note: "Back one level, nothing saved." };
    });
    const closeAll = () => setState((s) => ({ ...s, layers: [], activeTab: -1, note: "Closed." }));
    /** Cancel a record: in a group its tab closes (a new customer takes its new address along) and its origin comes to the front. */
    const cancel = (layer: Layer, inPane: boolean) => {
        if (!tabs) return inPane ? closeAll() : back();
        setState((s) => layer === "newAddress"
            ? withoutTabs(s, ["newAddress"], "newCustomer", "Address cancelled: its tab closed, the new customer is in front again.")
            : withoutTabs(s, ["newCustomer", "newAddress"], null, "Cancelled: the tab closed, the order is in front again."));
    };
    const saveAddress = () => setState((s) => {
        if (tabs) return { ...withoutTabs(s, ["newAddress"], "newCustomer", "Address saved: set in the new customer, whose tab is in front again."), address: ADDRESS };
        const layers = s.layers.slice(0, -1);
        return { ...s, layers, address: ADDRESS, activeTab: layers.length - 1, note: "Address saved and set in the customer form." };
    });
    const saveCustomer = () => setState((s) => {
        if (tabs) return { ...withoutTabs(s, ["newCustomer", "newAddress"], null, "Customer saved: set in the order, its tab closed, the order is in front again."), customer: CUSTOMER };
        if (returns) return { ...s, layers: [], customer: CUSTOMER, activeTab: -1, note: "Customer saved and set in the order." };
        // A pane or a tab of its own: saved, but the order does not know yet.
        const layers = [...s.layers.slice(0, -1), "savedCustomer" as Layer];
        return { ...s, layers, activeTab: layers.length - 1, note: "Customer saved. The order's field is still empty: it needs the way back." };
    });
    const useInOrder = () => setState((s) => ({
        ...s,
        customer: CUSTOMER,
        layers: s.layers.map((l) => (l === "savedCustomer" ? "viewCustomer" : l)),
        activeTab: -1,
        note: "Set in the order; the customer stays open next to it.",
    }));
    const showTab = (index: number) => setState((s) => ({
        ...s,
        activeTab: index,
        groupCollapsed: index >= 0 ? false : s.groupCollapsed,
        note: index >= 0 ? `The tab “${LAYER_TITLE[s.layers[index]!]}” is in front.` : "The order is in front.",
    }));
    /** Closing a tab of the group is cancelling it: a new customer takes its new address along. */
    const closeTab = (index: number) => {
        const layer = state.layers[index];
        if (layer === "newCustomer" || layer === "newAddress") return cancel(layer, true);
        setState((s) => withoutTabs(s, [layer!], null, "Tab closed, the order is in front again."));
    };
    const toggleGroup = () => setState((s) => ({
        ...s,
        groupCollapsed: !s.groupCollapsed,
        activeTab: s.groupCollapsed ? s.activeTab : -1,
        note: s.groupCollapsed ? "Group unfolded." : "Group folded into its label; the records stay open.",
    }));
    /** Closing the order asks first while its group holds records. */
    const closeOrder = () => setState((s) => (s.layers.length > 0
        ? { ...s, confirmClose: true, activeTab: -1, note: "Closing the order asks first, because records of its group are open." }
        : { ...s, orderClosed: true, note: "Order closed." }));
    const keepOrder = () => setState((s) => ({ ...s, confirmClose: false, note: "Kept open." }));
    const closeGroup = () => setState((s) => ({ ...s, confirmClose: false, orderClosed: true, layers: [], activeTab: -1, note: "The order and its group closed together." }));
    const reset = () => setState(INITIAL);
    return {
        state, top, tabs, open, back, closeAll, cancel, saveAddress, saveCustomer, useInOrder, showTab, closeTab,
        toggleGroup, closeOrder, keepOrder, closeGroup, reset,
    };
}

type Flow = ReturnType<typeof useFlow>;

/** A record being created for this field elsewhere: in another tab of the group, or in the docked column. */
interface PendingTab {
    title: string;
    /** Where, after "Being created": `in the tab “New customer”`. */
    where: string;
    /** Brings it to the front (tabs); none when it is in view anyway (the docked column). */
    onShow?: () => void;
}

/** A read-only reference field with its icon actions at the end. */
function ReferenceField(props: {
    label: string; value: string | null; placeholder: string; onCreate: () => void; onView?: () => void; pending?: PendingTab;
}) {
    const { label, value, placeholder, onCreate, onView, pending } = props;
    return (
        <TextField
            label={label}
            readOnly
            size="small"
            value={value ?? ""}
            placeholder={pending ? `Being created ${pending.where}` : placeholder}
            helperText={pending ? "Saving there fills this field." : undefined}
            endAdornment={
                <span className={styles.actions}>
                    {pending?.onShow && (
                        <Tooltip title={`Show the tab “${pending.title}”`}>
                            <IconButton size="small" color="primary" onClick={pending.onShow}><Icon name="tab" size="md" /></IconButton>
                        </Tooltip>
                    )}
                    {value && onView && (
                        <Tooltip title={`Open ${label.toLowerCase()}`}>
                            <IconButton size="small" onClick={onView}><Icon name="visibility" size="md" /></IconButton>
                        </Tooltip>
                    )}
                    <Tooltip title="Choose from the list">
                        <IconButton size="small"><Icon name="manage_search" size="md" /></IconButton>
                    </Tooltip>
                    <Tooltip title={`Create new ${label.toLowerCase()}`}>
                        <IconButton size="small" onClick={onCreate}><Icon name="add" size="md" /></IconButton>
                    </Tooltip>
                </span>
            }
        />
    );
}

/** The field's record open elsewhere: in a tab of the group (one click to it) or in the docked column. */
function pendingTab(flow: Flow, layer: Layer, docked = false): PendingTab | undefined {
    const index = flow.state.layers.indexOf(layer);
    if (index < 0) return undefined;
    if (flow.tabs) return { title: LAYER_TITLE[layer], where: `in the tab “${LAYER_TITLE[layer]}”`, onShow: () => flow.showTab(index) };
    return docked ? { title: LAYER_TITLE[layer], where: "in the column on the right" } : undefined;
}

/** Tab style: the line above a record's tab naming where it came from, one click back. */
function OriginBar({ layer, flow }: { layer: Layer; flow: Flow }) {
    const fromCustomer = layer === "newAddress";
    const origin = fromCustomer ? "New customer" : "Order 4711";
    const backTo = () => flow.showTab(fromCustomer ? flow.state.layers.indexOf("newCustomer") : -1);
    const text = layer === "viewCustomer"
        ? "Opened from its customer field"
        : `Saving fills its ${fromCustomer ? "address" : "customer"} field and brings it to the front`;
    return (
        <div className={styles.origin}>
            <Button size="small" startIcon={<Icon name="arrow_back" size="md" />} onClick={backTo}>{origin}</Button>
            <Text variant="caption" color="muted">{text}</Text>
        </div>
    );
}

/** The order page in the tab: header and three fields. */
function OrderPage({ flow, createStyle, viewStyle }: { flow: Flow; createStyle: OpenStyle; viewStyle: OpenStyle }) {
    const docked = createStyle === "dock";
    return (
        <div className={styles.page}>
            <Text variant="heading">Order 4711</Text>
            <ReferenceField
                label="Customer"
                value={flow.state.customer}
                placeholder="No customer chosen"
                pending={pendingTab(flow, "newCustomer", docked)}
                onCreate={() => flow.open("newCustomer", createStyle, "New customer opened.")}
                onView={() => flow.open("viewCustomer", viewStyle, "Customer opened to look at.")}
            />
            <TextField label="Delivery date" size="small" defaultValue="12/03/2026" />
            <TextField label="Note" size="small" defaultValue="Delivery to the side entrance" />
        </div>
    );
}

/** The content of one open record, with its own buttons. */
function LayerBody({ layer, flow, inPane }: { layer: Layer; flow: Flow; inPane: boolean }) {
    if (layer === "newCustomer") {
        return (
            <>
                <div className={styles.layerFields}>
                    <TextField label="Name" size="small" defaultValue="Druckerei Neumann" />
                    <TextField label="City" size="small" defaultValue="Leipzig" />
                    <ReferenceField
                        label="Address"
                        value={flow.state.address}
                        placeholder="No billing address"
                        pending={pendingTab(flow, "newAddress")}
                        onCreate={() => flow.open("newAddress", flow.tabs ? "tab" : "sheet", flow.tabs ? "New address opened in its own tab." : "New address opened on top of the new customer.")}
                    />
                </div>
                <div className={styles.layerFooter}>
                    <Button size="small" onClick={() => flow.cancel("newCustomer", inPane)}>Cancel</Button>
                    <Button size="small" variant="contained" onClick={flow.saveCustomer}>Save</Button>
                </div>
            </>
        );
    }
    if (layer === "newAddress") {
        return (
            <>
                <div className={styles.layerFields}>
                    <TextField label="Street" size="small" defaultValue="Hafenstraße 12" />
                    <TextField label="ZIP and city" size="small" defaultValue="04109 Leipzig" />
                </div>
                <div className={styles.layerFooter}>
                    <Button size="small" onClick={() => (flow.tabs ? flow.cancel("newAddress", true) : flow.back())}>Cancel</Button>
                    <Button size="small" variant="contained" onClick={flow.saveAddress}>Save</Button>
                </div>
            </>
        );
    }
    return (
        <>
            {layer === "savedCustomer" && (
                <Alert
                    severity="info"
                    action={<Button size="small" onClick={flow.useInOrder}>Use</Button>}
                >
                    Use as customer of order 4711?
                </Alert>
            )}
            <dl className={styles.facts}>
                <dt><Text variant="label" color="muted">Number</Text></dt><dd><Text>K-2093</Text></dd>
                <dt><Text variant="label" color="muted">City</Text></dt><dd><Text>Leipzig</Text></dd>
                <dt><Text variant="label" color="muted">Address</Text></dt><dd><Text>{flow.state.address ?? "–"}</Text></dd>
                <dt><Text variant="label" color="muted">Open orders</Text></dt><dd><Text>3</Text></dd>
            </dl>
        </>
    );
}

/** Title row of a sheet or pane: back arrow and the levels as a breadcrumb, then the end actions. */
function LayerHeader({ layers, flow, actions }: { layers: Layer[]; flow: Flow; actions?: React.ReactNode }) {
    return (
        <div className={styles.layerHeader}>
            {layers.length > 1 && (
                <Tooltip title="Back">
                    <IconButton size="small" onClick={flow.back}><Icon name="arrow_back" size="md" /></IconButton>
                </Tooltip>
            )}
            <Text variant="bodyStrong" noWrap className={styles.layerTitle}>
                {layers.map((layer, index) => (
                    <React.Fragment key={layer + index}>
                        {index > 0 && <span className={styles.crumbSeparator}> › </span>}
                        <span className={index < layers.length - 1 ? styles.crumbPast : undefined}>{LAYER_TITLE[layer]}</span>
                    </React.Fragment>
                ))}
            </Text>
            {actions}
            <Tooltip title="Close">
                <IconButton size="small" onClick={flow.closeAll}><Icon name="close" size="md" /></IconButton>
            </Tooltip>
        </div>
    );
}

/** The tab bar of the app frame; the tab style adds the group of records opened from the order. */
function TabBar({ flow, grouped }: { flow: Flow; grouped: boolean }) {
    const { layers, activeTab, groupCollapsed, orderClosed } = flow.state;
    const hasGroup = grouped && layers.length > 0;
    if (orderClosed) {
        return <div className={styles.tabBar}><span className={styles.tab} data-active=""><Icon name="list" size="sm" />Orders</span></div>;
    }
    return (
        <div className={styles.tabBar}>
            <span className={styles.tab}><Icon name="list" size="sm" />Orders</span>
            <span className={hasGroup ? styles.group : styles.groupPlain}>
                {hasGroup && (
                    <Tooltip title={groupCollapsed ? "Unfold the group" : "Fold the group"}>
                        <button type="button" className={styles.groupLabel} onClick={flow.toggleGroup}>
                            {groupCollapsed ? `4711 · ${layers.length}` : "4711"}
                        </button>
                    </Tooltip>
                )}
                <span className={styles.tab} data-active={!grouped || activeTab === -1 ? "" : undefined}>
                    <button type="button" className={styles.tabButton} onClick={() => flow.showTab(-1)}>
                        <Icon name="receipt_long" size="sm" />Order 4711
                    </button>
                    {grouped && (
                        <button type="button" className={styles.tabClose} aria-label="Close tab" onClick={flow.closeOrder}>
                            <Icon name="close" size="sm" />
                        </button>
                    )}
                </span>
                {grouped && !groupCollapsed && layers.map((layer, index) => (
                    <span key={layer + index} className={styles.tab} data-active={activeTab === index ? "" : undefined}>
                        <button type="button" className={styles.tabButton} onClick={() => flow.showTab(index)}>
                            <Icon name={LAYER_ICON[layer]} size="sm" />{LAYER_TITLE[layer]}
                        </button>
                        <button type="button" className={styles.tabClose} aria-label="Close tab" onClick={() => flow.closeTab(index)}>
                            <Icon name="close" size="sm" />
                        </button>
                    </span>
                ))}
            </span>
        </div>
    );
}

/** The page's sidebar (activity, actions): full while nothing is docked, its 48px strip while a column is open. */
function Rail({ folded }: { folded: boolean }) {
    if (folded) {
        return (
            <aside className={styles.railStrip} aria-label="Sidebar, folded">
                <Tooltip title="Activity" placement="left"><IconButton size="small"><Icon name="history" size="md" /></IconButton></Tooltip>
                <Tooltip title="Actions" placement="left"><IconButton size="small"><Icon name="bolt" size="md" /></IconButton></Tooltip>
            </aside>
        );
    }
    return (
        <aside className={styles.rail} aria-label="Sidebar">
            <Text variant="label" color="muted">Activity</Text>
            <Text variant="caption" color="muted">Today 09:12 · order created</Text>
            <Text variant="caption" color="muted">Today 09:14 · delivery date set</Text>
        </aside>
    );
}

/** The mini app: tab bar, the order, and the open records in the given styles. */
function AppFrame({ createStyle, viewStyle }: { createStyle: OpenStyle; viewStyle: OpenStyle }) {
    const flow = useFlow(createStyle);
    const { layers, activeTab } = flow.state;
    // Which style the open records use: the one of the flow that opened the first of them.
    const style: OpenStyle = layers[0] === "viewCustomer" ? viewStyle : createStyle;
    const grouped = createStyle === "tab" || viewStyle === "tab";

    let body: React.ReactNode;
    if (flow.state.orderClosed) {
        body = <div className={styles.page}><Text color="muted">Order 4711 and the records of its group are closed.</Text></div>;
    } else if (layers.length === 0 || style === "dialog" || style === "sheet") {
        body = <OrderPage flow={flow} createStyle={createStyle} viewStyle={viewStyle} />;
    } else if (style === "split" || style === "dock") {
        body = (
            <div className={styles.split}>
                <OrderPage flow={flow} createStyle={createStyle} viewStyle={viewStyle} />
                <section className={styles.pane}>
                    <LayerHeader layers={layers} flow={flow} />
                    <div className={styles.layerBody}><LayerBody key={flow.top} layer={flow.top!} flow={flow} inPane={style === "split"} /></div>
                </section>
            </div>
        );
    } else {
        const layer = activeTab >= 0 ? layers[activeTab] : undefined;
        body = layer
            ? <div className={styles.tabPage}><OriginBar layer={layer} flow={flow} /><Text variant="heading">{LAYER_TITLE[layer]}</Text><LayerBody key={layer} layer={layer} flow={flow} inPane /></div>
            : <OrderPage flow={flow} createStyle={createStyle} viewStyle={viewStyle} />;
    }

    return (
        <Stack spacing={1}>
            <div className={styles.frame}>
                <TabBar flow={flow} grouped={grouped} />
                <div className={styles.body}>
                    {body}
                    {createStyle === "dock" && !flow.state.orderClosed && <Rail folded={layers.length > 0} />}
                    {flow.state.confirmClose && (
                        <div className={styles.confirm}>
                            <Alert
                                severity="warning"
                                action={(
                                    <span className={styles.actions}>
                                        <Button size="small" color="inherit" onClick={flow.keepOrder}>Keep</Button>
                                        <Button size="small" color="inherit" onClick={flow.closeGroup}>Close all</Button>
                                    </span>
                                )}
                            >
                                Close order 4711 with the {layers.length} {layers.length === 1 ? "record" : "records"} of its group?
                                {layers.some((l) => l === "newCustomer" || l === "newAddress") ? " New records not saved yet are lost." : ""}
                            </Alert>
                        </div>
                    )}
                    {layers.length > 0 && style === "dialog" && (
                        <div className={styles.backdrop}>
                            {layers.map((layer, index) => (
                                <section key={layer + index} className={styles.dialog} style={{ translate: `calc(${index} * var(--herp-space-3)) calc(${index} * var(--herp-space-3))` }}>
                                    <div className={styles.layerHeader}>
                                        <Text variant="bodyStrong" noWrap className={styles.layerTitle}>{LAYER_TITLE[layer]}</Text>
                                        {layer === "viewCustomer" && (
                                            <Tooltip title="Open in a new tab">
                                                <IconButton size="small"><Icon name="open_in_new" size="md" /></IconButton>
                                            </Tooltip>
                                        )}
                                        <Tooltip title="Close">
                                            <IconButton size="small" onClick={flow.back}><Icon name="close" size="md" /></IconButton>
                                        </Tooltip>
                                    </div>
                                    <div className={styles.layerBody}><LayerBody layer={layer} flow={flow} inPane={false} /></div>
                                </section>
                            ))}
                        </div>
                    )}
                    {layers.length > 0 && style === "sheet" && (
                        <div className={styles.sheetBackdrop}>
                            <section className={styles.sheet}>
                                <LayerHeader
                                    layers={layers}
                                    flow={flow}
                                    actions={flow.top === "viewCustomer" ? (
                                        <Tooltip title="Open in a split">
                                            <IconButton size="small"><Icon name="vertical_split" size="md" /></IconButton>
                                        </Tooltip>
                                    ) : undefined}
                                />
                                <div className={styles.layerBody}><LayerBody key={flow.top} layer={flow.top!} flow={flow} inPane={false} /></div>
                            </section>
                        </div>
                    )}
                </div>
            </div>
            <div className={styles.status}>
                <Text variant="caption" color="muted">{flow.state.note}</Text>
                <Button size="small" startIcon={<Icon name="restart_alt" size="md" />} onClick={flow.reset}>Start again</Button>
            </div>
        </Stack>
    );
}

/** Strengths and weaknesses of a version, two short lists beside the frame. */
function Verdict({ pros, cons }: { pros: string[]; cons: string[] }) {
    return (
        <div className={styles.verdict}>
            <div>
                <Text variant="label" color="success">Good</Text>
                <ul className={styles.list}>{pros.map((p) => <li key={p}><Text variant="body2">{p}</Text></li>)}</ul>
            </div>
            <div>
                <Text variant="label" color="error">Weak</Text>
                <ul className={styles.list}>{cons.map((c) => <li key={c}><Text variant="body2">{c}</Text></li>)}</ul>
            </div>
        </div>
    );
}

interface Version {
    title: string;
    createStyle: OpenStyle;
    viewStyle: OpenStyle;
    pros: string[];
    cons: string[];
}

const VERSIONS: ReadonlyArray<Version> = [
    {
        title: "Today · centred windows, stacked",
        createStyle: "dialog",
        viewStyle: "dialog",
        pros: ["Clear start and end: Save hands the record back to the field", "Known pattern, works on the phone as a full screen"],
        cons: ["Covers the order you are filling in", "Window on window gets confusing from the second level", "Looking at a record blocks the page, no comparing"],
    },
    {
        title: "A · sheet from the right, levels as a breadcrumb",
        createStyle: "sheet",
        viewStyle: "sheet",
        pros: ["Save still hands the record back", "The order stays visible on the left", "Deeper levels replace the content, back arrow instead of a stack", "Phone: the same sheet full screen"],
        cons: ["Looking at a record still blocks the page", "Half width: wide forms wrap"],
    },
    {
        title: "B · split, the record in a second pane",
        createStyle: "split",
        viewStyle: "split",
        pros: ["Order and record side by side, both usable", "Good for comparing and for working on both", "Exists today (right-click → open in split)"],
        cons: ["No way back on its own: the field needs “Use as customer”", "Unclear when the pane closes", "No split on the phone"],
    },
    {
        title: "C · tab group, each record its own tab, the group leads back",
        createStyle: "tab",
        viewStyle: "tab",
        pros: [
            "Full width for every record",
            "The group is the way back: Save fills the field and brings its origin to the front",
            "The field shows where its record is being created, one click to that tab",
            "Each tab names its origin, one click back",
            "One tab per record, folding the group tidies the bar, closing the order asks and takes the group along",
        ],
        cons: [
            "Order and record never side by side: switching, not comparing",
            "The tab model needs an origin and a group per tab (app state, no API)",
            "No tabs on the phone: falls back to a full-screen sheet",
        ],
    },
    {
        title: "E · docked column, order and record both editable (chosen 2026-12-04; C on the phone, built)",
        createStyle: "dock",
        viewStyle: "dock",
        pros: [
            "Order and record side by side, both editable: you can keep filling the order",
            "The column knows its field: Save fills it and closes the column, no “Use as” step",
            "The field says the record is being made in the column",
            "Deeper levels (new address) are a breadcrumb inside the column, back arrow instead of a stack",
            "The sidebar folds to its strip while the column is open and comes back after",
        ],
        cons: [
            "Half width each: wide forms wrap",
            "No room for a column on the phone: falls back to a full-screen sheet",
            "Typing in the order while the column is open needs a clear rule for unsaved changes on closing",
        ],
    },
    {
        title: "D · mix: create in a sheet, look at in a split",
        createStyle: "sheet",
        viewStyle: "split",
        pros: ["Each intent its pattern: fill a field → sheet with a result, look at → pane next to it", "Both exist in parts already (split, rail)"],
        cons: ["Two patterns to learn (the icon tells which: + or eye)", "Needs the kit's Drawer, which is still open"],
    },
];

export function RecordWindowProposalSection() {
    return (
        <Stack spacing={4}>
            {VERSIONS.map((version) => (
                <TileGroup key={version.title} title={version.title}>
                    <div className={styles.row}>
                        <div className={styles.frameColumn}>
                            <AppFrame createStyle={version.createStyle} viewStyle={version.viewStyle} />
                        </div>
                        <Verdict pros={version.pros} cons={version.cons} />
                    </div>
                </TileGroup>
            ))}
        </Stack>
    );
}
