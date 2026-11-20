import * as React from "react";
import { Avatar, Chip, ContextMenu, Divider, Icon, IconButton, ListItemIcon, ListItemText, MenuGroup, MenuItem, Text, Tooltip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui ContextMenu: right-click (or long press, or the context-menu
 * key / Shift+F10 on the focused element) opens the Menu's items at the pointer or below the element:
 * a persona avatar in a tooltip with "Open in new tab" / "Open in split", a reference with its record
 * actions in groups, a list row, and a disabled one that keeps the browser's own menu.
 */

function PersonaTile() {
    const [open, setOpen] = React.useState(false);
    const [last, setLast] = React.useState("—");
    return (
        <Tile name="Persona avatar (inside a Tooltip)" note={`Last chosen: ${last}`}>
            <Tooltip title="Sales" disabled={open}>
                <ContextMenu
                    menuLabel="Sales"
                    onOpenChange={setOpen}
                    menu={<>
                        <MenuItem onClick={() => setLast("Open in new tab")}>
                            <ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon>
                            <ListItemText>Open in new tab</ListItemText>
                        </MenuItem>
                        <MenuItem onClick={() => setLast("Open in split")}>
                            <ListItemIcon><Icon name="vertical_split" size="md" /></ListItemIcon>
                            <ListItemText>Open in split</ListItemText>
                        </MenuItem>
                    </>}
                >
                    <IconButton size="small" aria-label="Sales"><Avatar size="small" color="indigo"><Icon name="storefront" size="sm" /></Avatar></IconButton>
                </ContextMenu>
            </Tooltip>
        </Tile>
    );
}

function ReferenceTile() {
    return (
        <Tile name="Reference with record actions">
            <ContextMenu
                menuLabel="Flamingo Wear"
                menu={<>
                    <MenuGroup label="Open">
                        <MenuItem><ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon><ListItemText>In new tab</ListItemText></MenuItem>
                        <MenuItem><ListItemIcon><Icon name="vertical_split" size="md" /></ListItemIcon><ListItemText>In split</ListItemText></MenuItem>
                    </MenuGroup>
                    <Divider />
                    <MenuItem><ListItemIcon><Icon name="content_copy" size="md" /></ListItemIcon><ListItemText>Copy link</ListItemText></MenuItem>
                </>}
            >
                <Chip label="Flamingo Wear" variant="outlined" onClick={() => undefined} />
            </ContextMenu>
        </Tile>
    );
}

function DisabledTile() {
    return (
        <Tile name="disabled: the browser's own menu">
            <ContextMenu disabled menuLabel="Note" menu={<MenuItem>Never shown</MenuItem>}>
                <Text component="span" tabIndex={0}>Right-click this text</Text>
            </ContextMenu>
        </Tile>
    );
}

export function ContextMenuSection() {
    return (
        <TileGroup title="Right-click, long press, or the context-menu key / Shift+F10">
            <TileGrid>
                <PersonaTile />
                <ReferenceTile />
                <DisabledTile />
            </TileGrid>
        </TileGroup>
    );
}
