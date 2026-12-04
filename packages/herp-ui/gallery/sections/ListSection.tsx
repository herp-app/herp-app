import * as React from "react";
import { Collapse, Icon, IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./ListSection.module.css";

/**
 * @file Gallery section of the herp-ui List family and Collapse: the left menu of the app shell
 * (group heading, icons, the current entry selected, a collapsible group, a disabled entry), a dense
 * list with two-line entries and a secondary action, link entries, and a result list (search hits:
 * `variant="result"` rows with dividers under tinted group headings, the chosen row follows the
 * mouse, a hit that holds a link of its own is a `<div>` row via `element="div"`). As in MUI, a
 * clickable row is a ListItemButton inside a ListItem.
 */

const PRODUCT_ENTRIES: ReadonlyArray<{ label: string; icon: string }> = [
    { label: "Product Types", icon: "category" },
    { label: "Products", icon: "article" },
    { label: "Variants", icon: "auto_awesome_motion" },
    { label: "Customer Article Infos", icon: "description" },
];

function SideMenuTile() {
    const [current, setCurrent] = React.useState("Variants");
    const [ordersOpen, setOrdersOpen] = React.useState(true);
    return (
        <Tile name="Left menu (click entries, fold Ordermanagement)">
            <nav aria-label="Menu" className={styles.menu}>
                <List subheader={<ListSubheader>Productmanagement</ListSubheader>}>
                    {PRODUCT_ENTRIES.map(({ label, icon }) => (
                        <ListItem key={label}>
                            <ListItemButton selected={current === label} onClick={() => setCurrent(label)}>
                                <ListItemIcon><Icon name={icon} size="md" /></ListItemIcon>
                                <ListItemText>{label}</ListItemText>
                            </ListItemButton>
                        </ListItem>
                    ))}
                    <ListItem>
                        <ListItemButton onClick={() => setOrdersOpen(!ordersOpen)} aria-expanded={ordersOpen}>
                            <ListItemIcon><Icon name="calculate" size="md" /></ListItemIcon>
                            <ListItemText>Ordermanagement</ListItemText>
                            <Icon name={ordersOpen ? "expand_less" : "expand_more"} size="md" />
                        </ListItemButton>
                    </ListItem>
                    <li className={styles.row}>
                        <Collapse in={ordersOpen}>
                            <List disablePadding>
                                {["Calculations", "Price Rules"].map((label) => (
                                    <ListItem key={label}>
                                        <ListItemButton selected={current === label} onClick={() => setCurrent(label)} className={styles.nested}>
                                            <ListItemText>{label}</ListItemText>
                                        </ListItemButton>
                                    </ListItem>
                                ))}
                                <ListItem>
                                    <ListItemButton disabled className={styles.nested}>
                                        <ListItemText>Archive (no access)</ListItemText>
                                    </ListItemButton>
                                </ListItem>
                            </List>
                        </Collapse>
                    </li>
                </List>
            </nav>
        </Tile>
    );
}

const RESULT_GROUPS: ReadonlyArray<{ group: string; hits: ReadonlyArray<{ label: string; detail?: string; icon?: string; type?: string }> }> = [
    { group: "Navigation", hits: [{ label: "Orders", detail: "Ordermanagement", icon: "receipt_long" }, { label: "Order settings", icon: "settings" }] },
    { group: "Records", hits: [{ label: "Order 2026-0142", detail: "Beschriftung Ethernet Kabel", type: "Order" }, { label: "Order 2026-0143", detail: "Visitenkarten, 250 Stk.", type: "Order" }] },
];

function ResultListTile() {
    const [chosen, setChosen] = React.useState(0);
    const [opened, setOpened] = React.useState("");
    let index = -1;
    return (
        <Tile name={`Result list (variant result, div rows, divider); opened: ${opened || "–"}`}>
            <List dense disablePadding className={styles.fill}>
                {RESULT_GROUPS.flatMap(({ group, hits }) => [
                    <ListSubheader key={group} className={styles.band}>{group}</ListSubheader>,
                    ...hits.map((hit) => {
                        index += 1;
                        const own = index;
                        const isRecord = hit.type !== undefined;
                        return (
                            <ListItem key={hit.label} divider>
                                <ListItemButton
                                    variant="result"
                                    element={isRecord ? "div" : "button"}
                                    selected={chosen === own}
                                    onMouseEnter={() => setChosen(own)}
                                    onClick={() => setOpened(hit.label)}
                                >
                                    {hit.icon !== undefined && <ListItemIcon><Icon name={hit.icon} /></ListItemIcon>}
                                    {isRecord ? (
                                        <span className={styles.hit}>
                                            <a href="#list" onClick={(event) => event.stopPropagation()}>{hit.label}</a>
                                            <span className={styles.muted}>{hit.detail}</span>
                                        </span>
                                    ) : (
                                        <ListItemText primary={hit.label} secondary={hit.detail} />
                                    )}
                                    {isRecord && <span className={styles.muted}>{hit.type}</span>}
                                </ListItemButton>
                            </ListItem>
                        );
                    }),
                ])}
            </List>
        </Tile>
    );
}

function RemoveButton() {
    return <Tooltip title="Remove"><IconButton size="small"><Icon name="close" size="md" /></IconButton></Tooltip>;
}

export function ListSection() {
    return (
        <TileGroup title="Lists">
            <TileGrid>
                <SideMenuTile />
                <Tile name="dense, two lines, secondary action">
                    <List dense className={styles.fill}>
                        <ListItem secondaryAction={<RemoveButton />}>
                            <ListItemIcon><Icon name="insert_drive_file" size="md" /></ListItemIcon>
                            <ListItemText primary="Artwork_v3.pdf" secondary="2.4 MB · 19.10.2026" />
                        </ListItem>
                        <ListItem secondaryAction={<RemoveButton />}>
                            <ListItemIcon><Icon name="image" size="md" /></ListItemIcon>
                            <ListItemText primary="Preview.png" secondary="640 KB · 21.09.2026" />
                        </ListItem>
                    </List>
                </Tile>
                <ResultListTile />
                <Tile name="Links (href), recently opened">
                    <List dense className={styles.fill} subheader={<ListSubheader>Recently opened</ListSubheader>}>
                        <ListItem>
                            <ListItemButton href="#list">
                                <ListItemIcon><Icon name="history" size="sm" /></ListItemIcon>
                                <ListItemText>Order 2026-0142</ListItemText>
                            </ListItemButton>
                        </ListItem>
                        <ListItem>
                            <ListItemButton href="#list">
                                <ListItemIcon><Icon name="history" size="sm" /></ListItemIcon>
                                <ListItemText>Beschriftung Ethernet Kabel, 57+Lam., 52 Stk.</ListItemText>
                            </ListItemButton>
                        </ListItem>
                    </List>
                </Tile>
            </TileGrid>
        </TileGroup>
    );
}
