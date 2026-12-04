import * as React from "react";
import { Avatar, DatePicker, DateTimePicker } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui DateTimePicker: every field state in one grid (empty, value,
 * helper text, required, error, disabled, read only, changed, locked, small, a presence avatar in the
 * end adornment), a controlled field that prints the local "YYYY-MM-DDTHH:mm" value it reports, a 15
 * minute step with a min / max range, a DatePicker beside it for comparison, and en-US / en-GB order.
 */

function ControlledTile() {
    const [value, setValue] = React.useState<string | null>("2026-11-24T09:30");
    return (
        <Tile name="controlled (de-DE)" note={`value: ${value ?? "null"}`}>
            <DateTimePicker label="Start" locale="de-DE" value={value} onValueChange={setValue} />
        </Tile>
    );
}

function SteppedTile() {
    const [value, setValue] = React.useState<string | null>("2026-11-24T09:00");
    return (
        <Tile name="15 minute step, 10 to 28 Nov, 08:00 to 18:00" note={`value: ${value ?? "null"}`}>
            <DateTimePicker
                label="Slot"
                locale="de-DE"
                value={value}
                onValueChange={setValue}
                minuteStep={15}
                minDate="2026-11-10T08:00"
                maxDate="2026-11-28T18:00"
            />
        </Tile>
    );
}

export function DateTimePickerSection() {
    return (
        <>
            <TileGroup title="States (German order)">
                <TileGrid>
                    <ControlledTile />
                    <SteppedTile />
                    <Tile name="beside a DatePicker">
                        <DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-24" />
                    </Tile>
                    <Tile name="empty"><DateTimePicker label="Start" locale="de-DE" /></Tile>
                    <Tile name="helper text"><DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T07:45" helperText="Local time of the site" /></Tile>
                    <Tile name="required"><DateTimePicker label="Start" locale="de-DE" required /></Tile>
                    <Tile name="error"><DateTimePicker label="End" locale="de-DE" defaultValue="2026-11-23T06:00" error helperText="Must be after the start" /></Tile>
                    <Tile name="disabled"><DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T09:30" disabled /></Tile>
                    <Tile name="read only"><DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T09:30" readOnly /></Tile>
                    <Tile name="changed"><DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T09:30" changed /></Tile>
                    <Tile name="locked"><DateTimePicker label="Created" locale="de-DE" defaultValue="2026-10-12T16:12" locked /></Tile>
                    <Tile name="small"><DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T09:30" size="small" /></Tile>
                    <Tile name="presence in end adornment">
                        <DateTimePicker label="Start" locale="de-DE" defaultValue="2026-11-24T09:30" endAdornment={<Avatar size="small" color="teal">JH</Avatar>} />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Other locale">
                <TileGrid>
                    <Tile name="en-US (12 h)"><DateTimePicker label="Start" locale="en-US" defaultValue="2026-11-24T14:30" /></Tile>
                    <Tile name="en-GB"><DateTimePicker label="Start" locale="en-GB" defaultValue="2026-11-24T14:30" /></Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
