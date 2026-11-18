import * as React from "react";
import { ACCENT_COLORS, Avatar, Chip, Icon, StatusChip } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Chip and StatusChip: the order statuses of the boards, the
 * accent palette and picked colours, filled and outlined, sizes, icon and avatar, removable tags, and
 * filter chips with the selected look.
 */

const STATUSES: ReadonlyArray<{ label: string; color: string }> = [
    { label: "Order created", color: "primary" },
    { label: "In production", color: "amber" },
    { label: "In delivery", color: "teal" },
    { label: "Delivered", color: "green" },
    { label: "Invoice", color: "secondary" },
    { label: "On hold", color: "pink" },
    { label: "Done", color: "grey" },
];

const PICKED: ReadonlyArray<string> = ["#ffeb3b", "#7b1fa2", "#00bcd4", "#ff5722"];

function RemovableTile() {
    const [roles, setRoles] = React.useState(["Sale", "Purchase", "Production"]);
    return (
        <Tile name="Removable (onDelete)" note={roles.length === 0 ? "All removed" : undefined}>
            {roles.map((role) => (
                <Chip key={role} label={role} variant="outlined" onDelete={() => setRoles(roles.filter((r) => r !== role))} deleteLabel={`Remove ${role}`} />
            ))}
        </Tile>
    );
}

function FilterTile() {
    const [filter, setFilter] = React.useState("all");
    const filters = [["all", "All"], ["comments", "Comments"], ["changes", "Changes"], ["usage", "Usage"]];
    return (
        <Tile name="Filter chips (selected)">
            {filters.map(([id, label]) => (
                <Chip key={id} label={label} size="medium" variant="outlined" selected={filter === id} onClick={() => setFilter(id)} />
            ))}
        </Tile>
    );
}

export function ChipSection() {
    return (
        <>
            <TileGroup title="StatusChip (order status, lifecycle)">
                <TileGrid>
                    <Tile name="Statuses of the boards">
                        {STATUSES.map(({ label, color }) => <StatusChip key={label} label={label} color={color} />)}
                    </Tile>
                    <Tile name="Semantic: success, warning, error, info">
                        <StatusChip label="Active" color="success" />
                        <StatusChip label="Expiring" color="warning" />
                        <StatusChip label="Blocked" color="error" />
                        <StatusChip label="Draft" color="info" />
                    </Tile>
                    <Tile name="Picked colours (dot + tint)">
                        {PICKED.map((color) => <StatusChip key={color} label={color} color={color} />)}
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Accent palette, filled and outlined">
                <TileGrid width="narrow">
                    {ACCENT_COLORS.map((color) => (
                        <Tile key={color} name={color}>
                            <Chip label="Label" color={color} />
                            <Chip label="Label" color={color} variant="outlined" />
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Content and behaviour">
                <TileGrid>
                    <Tile name="Roles in the header (outlined)">
                        <StatusChip label="Active" color="success" />
                        <Chip label="Sale" variant="outlined" />
                    </Tile>
                    <Tile name="small · medium">
                        <Chip label="Small" color="primary" />
                        <Chip label="Medium" color="primary" size="medium" />
                    </Tile>
                    <Tile name="Icon and avatar">
                        <Chip label="3 comments" icon={<Icon name="chat_bubble_outline" size="sm" />} />
                        <Chip label="Johannes" avatar={<Avatar size="small" color="indigo">JH</Avatar>} variant="outlined" />
                    </Tile>
                    <RemovableTile />
                    <FilterTile />
                    <Tile name="Disabled">
                        <Chip label="Archived" disabled />
                        <Chip label="Filter" variant="outlined" onClick={() => undefined} disabled />
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
