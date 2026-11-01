import * as React from "react";
import { Icon, TextField } from "../../src";
import { Tile, TileGrid } from "../Tile";

/**
 * @file Gallery section of the herp-ui TextField: every state in one grid — default, placeholder,
 * value, helper text, required, error, disabled, changed, locked, small, start / end / icon
 * adornments, hidden label — plus a controlled field that prints its current value.
 */

function ControlledTile() {
    const [value, setValue] = React.useState("Jane Doe");
    return (
        <Tile name="Controlled" note={`Current value: ${JSON.stringify(value)}`}>
            <TextField label="Name" value={value} onValueChange={setValue} />
        </Tile>
    );
}

export function TextFieldSection() {
    return (
        <TileGrid>
            <Tile name="Default">
                <TextField label="Name" />
            </Tile>
            <Tile name="Placeholder">
                <TextField label="Name" placeholder="Jane Doe" />
            </Tile>
            <Tile name="With value">
                <TextField label="Name" defaultValue="Jane Doe" />
            </Tile>
            <Tile name="Helper text">
                <TextField label="Customer number" defaultValue="104233" helperText="Six digits, printed on every invoice" />
            </Tile>
            <Tile name="Required">
                <TextField label="Email" type="email" required />
            </Tile>
            <Tile name="Error with message">
                <TextField label="Email" type="email" defaultValue="jane@" error helperText="Enter a complete email address" />
            </Tile>
            <Tile name="Disabled">
                <TextField label="Name" defaultValue="Jane Doe" disabled />
            </Tile>
            <Tile name="Changed">
                <TextField label="Name" defaultValue="Jane Doe" changed />
            </Tile>
            <Tile name="Locked">
                <TextField label="Order number" defaultValue="2026-0042" locked />
            </Tile>
            <Tile name="Small">
                <TextField label="Quantity" defaultValue="12" size="small" />
            </Tile>
            <Tile name="Start adornment">
                <TextField label="Price" defaultValue="19.90" inputMode="decimal" startAdornment="€" />
            </Tile>
            <Tile name="End adornment">
                <TextField label="Weight" defaultValue="2.5" inputMode="decimal" endAdornment="kg" />
            </Tile>
            <Tile name="Icon adornment">
                <TextField label="Email" type="email" placeholder="name@example.com" startAdornment={<Icon name="mail_outline" size="md" />} />
            </Tile>
            <Tile name="Hidden label">
                <TextField label="Search" hideLabel type="search" placeholder="Search…" />
            </Tile>
            <ControlledTile />
        </TileGrid>
    );
}
