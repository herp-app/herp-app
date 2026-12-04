import * as React from "react";
import { Avatar, DatePicker, TimeField } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui TimeField: every field state in one grid (empty, value, helper
 * text, required, error, disabled, read only, changed, locked, small, a presence avatar in the end
 * adornment), a controlled field that prints the "HH:mm" value it reports, a 15 minute step and a
 * range 08:00 to 18:00, a DatePicker beside it for comparison, and the 12 h clock of en-US.
 */

function ControlledTile() {
    const [value, setValue] = React.useState<string | null>("09:30");
    return (
        <Tile name="controlled (de-DE)" note={`value: ${value ?? "null"}`}>
            <TimeField label="Start" locale="de-DE" value={value} onValueChange={setValue} />
        </Tile>
    );
}

function SteppedTile() {
    const [value, setValue] = React.useState<string | null>("09:00");
    return (
        <Tile name="15 minute step, 08:00 to 18:00" note={`value: ${value ?? "null"}`}>
            <TimeField label="Slot" locale="de-DE" value={value} onValueChange={setValue} minuteStep={15} minTime="08:00" maxTime="18:00" />
        </Tile>
    );
}

export function TimeFieldSection() {
    return (
        <>
            <TileGroup title="States (24 h)">
                <TileGrid>
                    <ControlledTile />
                    <SteppedTile />
                    <Tile name="beside a DatePicker">
                        <DatePicker label="Date" locale="de-DE" defaultValue="2026-11-24" />
                    </Tile>
                    <Tile name="empty"><TimeField label="Start" locale="de-DE" /></Tile>
                    <Tile name="helper text"><TimeField label="Start" locale="de-DE" defaultValue="07:45" helperText="Local time of the site" /></Tile>
                    <Tile name="required"><TimeField label="Start" locale="de-DE" required /></Tile>
                    <Tile name="error"><TimeField label="End" locale="de-DE" defaultValue="06:00" error helperText="Must be after the start" /></Tile>
                    <Tile name="disabled"><TimeField label="Start" locale="de-DE" defaultValue="09:30" disabled /></Tile>
                    <Tile name="read only"><TimeField label="Start" locale="de-DE" defaultValue="09:30" readOnly /></Tile>
                    <Tile name="changed"><TimeField label="Start" locale="de-DE" defaultValue="09:30" changed /></Tile>
                    <Tile name="locked"><TimeField label="Created at" locale="de-DE" defaultValue="16:12" locked /></Tile>
                    <Tile name="small"><TimeField label="Start" locale="de-DE" defaultValue="09:30" size="small" /></Tile>
                    <Tile name="presence in end adornment">
                        <TimeField label="Start" locale="de-DE" defaultValue="09:30" endAdornment={<Avatar size="small" color="teal">JH</Avatar>} />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Other locale">
                <TileGrid>
                    <Tile name="en-US (12 h)"><TimeField label="Start" locale="en-US" defaultValue="14:30" /></Tile>
                    <Tile name="en-GB"><TimeField label="Start" locale="en-GB" defaultValue="14:30" /></Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
