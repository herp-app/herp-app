import * as React from "react";
import { Avatar, Button, Divider, Icon, IconButton, ListItemIcon, ListItemText, Menu, MenuGroup, MenuItem, MenuSegmentedItem, MenuSwitchItem, Popover, Stack, Switch, Text, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./MenuSection.module.css";

/**
 * @file Gallery section of the herp-ui Menu and Popover in MUI's controlled shape (`open`, `anchorEl`,
 * `onClose`): an actions menu with icons, a divider, a disabled and a link item, and two actions at
 * the end of the row of an item that opens a page (new tab, split); a tenant menu with
 * the current choice selected; the user menu with a MenuSegmentedItem (appearance: light, dark,
 * system), MenuSwitchItems (one disabled) and a disabled segmented row; the saved filters menu of a
 * view (MenuGroups with headings, the active filter selected, own filters with a delete action); and a
 * Popover with free content. Open them with a click.
 */

/** State and handlers of one menu or popover, in MUI's anchorEl pattern. */
function useAnchor(): [HTMLElement | null, (event: React.MouseEvent<HTMLElement>) => void, () => void] {
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
    return [anchorEl, (event) => setAnchorEl(event.currentTarget), () => setAnchorEl(null)];
}

function ActionsMenuTile() {
    const [anchorEl, open, close] = useAnchor();
    const [last, setLast] = React.useState("—");
    return (
        <Tile name="Actions with icons" note={`Last chosen: ${last}`}>
            <Tooltip title="More actions">
                <IconButton onClick={open} aria-haspopup="menu" aria-expanded={anchorEl !== null}><Icon name="more_vert" size="md" /></IconButton>
            </Tooltip>
            <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={close} aria-label="Variant actions">
                <MenuItem
                    onClick={() => setLast("Edit")}
                    trailingAction={[
                        { icon: "open_in_new", label: "Open in new tab", onClick: () => setLast("Edit, in a new tab") },
                        { icon: "vertical_split", label: "Open in split", onClick: () => setLast("Edit, in a split") },
                    ]}
                >
                    <ListItemIcon><Icon name="edit" size="md" /></ListItemIcon>
                    <ListItemText>Edit</ListItemText>
                </MenuItem>
                <MenuItem onClick={() => setLast("Duplicate")}>
                    <ListItemIcon><Icon name="content_copy" size="md" /></ListItemIcon>
                    <ListItemText>Duplicate</ListItemText>
                </MenuItem>
                <MenuItem href="#menu">
                    <ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon>
                    <ListItemText>Open in new tab</ListItemText>
                </MenuItem>
                <Divider />
                <MenuItem disabled>
                    <ListItemIcon><Icon name="delete" size="md" /></ListItemIcon>
                    <ListItemText primary="Delete" secondary="Used in 1 order position" />
                </MenuItem>
            </Menu>
        </Tile>
    );
}

const TENANTS = ["HIS Print & Service", "Flamingo Wear"];

function TenantMenuTile() {
    const [anchorEl, open, close] = useAnchor();
    const [tenant, setTenant] = React.useState(TENANTS[0]);
    return (
        <Tile name="Choice with selected item (tenant)">
            <Button color="inherit" endIcon={<Icon name="arrow_drop_down" size="md" />} onClick={open}>{tenant}</Button>
            <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={close} aria-label="Tenant">
                {TENANTS.map((name) => (
                    <MenuItem key={name} selected={name === tenant} onClick={() => setTenant(name)}>
                        <ListItemIcon><Avatar size="small" variant="rounded" color={name === TENANTS[0] ? "primary" : "pink"}>{name.slice(0, 2).toUpperCase()}</Avatar></ListItemIcon>
                        <ListItemText>{name}</ListItemText>
                    </MenuItem>
                ))}
            </Menu>
        </Tile>
    );
}

const APPEARANCE = [
    { value: "light", icon: "light_mode", label: "Light" },
    { value: "dark", icon: "dark_mode", label: "Dark" },
    { value: "system", icon: "desktop_windows", label: "System" },
] as const;

const DENSITY = [
    { value: "compact", icon: "density_small", label: "Compact" },
    { value: "normal", icon: "density_medium", label: "Normal" },
] as const;

function UserMenuTile() {
    const [anchorEl, open, close] = useAnchor();
    const [appearance, setAppearance] = React.useState<"light" | "dark" | "system">("system");
    const [notify, setNotify] = React.useState(true);
    return (
        <Tile name="User menu with segments and a switch" note={`Appearance: ${appearance}`}>
            <Tooltip title="Account">
                <IconButton size="large" onClick={open}><Avatar color="indigo">JH</Avatar></IconButton>
            </Tooltip>
            <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={close} placement="bottom-end" aria-label="Account">
                <MenuItem>
                    <ListItemIcon><Icon name="person_outline" size="md" /></ListItemIcon>
                    <ListItemText primary="Johannes Hoffmann" secondary="Profile" />
                </MenuItem>
                <MenuSegmentedItem
                    icon="brightness_medium"
                    label="Appearance"
                    value={appearance}
                    onValueChange={setAppearance}
                    options={APPEARANCE}
                />
                <MenuSwitchItem checked={notify} onCheckedChange={setNotify}>
                    <ListItemIcon><Icon name="notifications_active" size="md" /></ListItemIcon>
                    <ListItemText>Browser notifications</ListItemText>
                </MenuSwitchItem>
                <MenuSwitchItem checked={false} onCheckedChange={() => undefined} disabled>
                    <ListItemIcon><Icon name="sync" size="md" /></ListItemIcon>
                    <ListItemText primary="Sync in background" secondary="Not supported here" />
                </MenuSwitchItem>
                <MenuSegmentedItem icon="text_fields" label="Density" value="normal" onValueChange={() => undefined} options={DENSITY} disabled />
                <Divider />
                <MenuItem>
                    <ListItemIcon><Icon name="logout" size="md" /></ListItemIcon>
                    <ListItemText>Log out</ListItemText>
                </MenuItem>
            </Menu>
        </Tile>
    );
}

const PREDEFINED_FILTERS = ["Open orders", "Due this week"];

function SavedFiltersTile() {
    const [anchorEl, open, close] = useAnchor();
    const [active, setActive] = React.useState("Open orders");
    const [own, setOwn] = React.useState(["Flamingo Wear, unpaid", "Samples"]);
    return (
        <Tile name="Saved filters (groups, delete action)" note={`Active: ${active}`}>
            <Button color="inherit" startIcon={<Icon name="filter_list" size="md" />} onClick={open}>Filter</Button>
            <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={close} placement="bottom-end" aria-label="Filter">
                <MenuItem>
                    <ListItemIcon><Icon name="tune" size="md" /></ListItemIcon>
                    <ListItemText>Set conditions</ListItemText>
                </MenuItem>
                <Divider />
                <MenuGroup label="Predefined filters" icon="filter_list">
                    {PREDEFINED_FILTERS.map((name) => (
                        <MenuItem key={name} selected={name === active} onClick={() => setActive(name)}>{name}</MenuItem>
                    ))}
                </MenuGroup>
                <MenuGroup label="My filters" icon="filter_list">
                    {own.map((name) => (
                        <MenuItem
                            key={name}
                            selected={name === active}
                            onClick={() => setActive(name)}
                            trailingAction={{ icon: "delete_outline", label: `Delete filter «${name}»`, onClick: () => setOwn(own.filter((entry) => entry !== name)) }}
                        >
                            {name}
                        </MenuItem>
                    ))}
                </MenuGroup>
                <Divider />
                <MenuItem>
                    <ListItemIcon><Icon name="bookmark_add" size="md" /></ListItemIcon>
                    <ListItemText>Save current filter</ListItemText>
                </MenuItem>
            </Menu>
        </Tile>
    );
}

function PopoverTile() {
    const [anchorEl, open, close] = useAnchor();
    return (
        <Tile name="Popover with free content">
            <Button variant="outlined" startIcon={<Icon name="tune" size="md" />} onClick={open}>Timeline settings</Button>
            <Popover open={anchorEl !== null} anchorEl={anchorEl} onClose={close} aria-label="Timeline settings">
                <Stack spacing={1.5} className={styles.popoverBody}>
                    <Text variant="heading" component="h3">Timeline</Text>
                    <Switch defaultChecked label="Newest first" />
                    <Switch label="Show sync events" />
                    <Stack direction="row" justifyContent="flex-end">
                        <Button onClick={close}>Done</Button>
                    </Stack>
                </Stack>
            </Popover>
        </Tile>
    );
}

export function MenuSection() {
    return (
        <TileGroup title="Click to open">
            <TileGrid>
                <ActionsMenuTile />
                <TenantMenuTile />
                <UserMenuTile />
                <SavedFiltersTile />
                <PopoverTile />
            </TileGrid>
        </TileGroup>
    );
}
