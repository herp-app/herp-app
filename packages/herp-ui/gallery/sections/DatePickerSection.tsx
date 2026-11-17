import * as React from "react";
import { Avatar, DatePicker, TextField } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui DatePicker: every field state in one grid — empty, value,
 * helper text, required, error, disabled, changed, locked, small, a presence avatar in the end
 * adornment, a min / max range — in German (TT.MM.JJJJ) and English (MM/DD/YYYY) order, plus a
 * controlled field that prints the ISO value it reports and a TextField beside it for comparison.
 */

function ControlledTile() {
    const [value, setValue] = React.useState<string | null>("2026-11-17");
    return (
        <Tile name="controlled (de-DE)" note={`value: ${value ?? "null"}`}>
            <DatePicker label="Delivery date" locale="de-DE" value={value} onValueChange={setValue} />
        </Tile>
    );
}

export function DatePickerSection() {
    return (
        <>
            <TileGroup title="States (German order)">
                <TileGrid>
                    <ControlledTile />
                    <Tile name="beside a TextField">
                        <TextField label="Customer order no." defaultValue="PO-88213" />
                    </Tile>
                    <Tile name="empty"><DatePicker label="Delivery date" locale="de-DE" /></Tile>
                    <Tile name="helper text"><DatePicker label="Valid until" locale="de-DE" defaultValue="2026-12-31" helperText="Last day the offer holds" /></Tile>
                    <Tile name="required"><DatePicker label="Order date" locale="de-DE" required /></Tile>
                    <Tile name="error"><DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-10-01" error helperText="Must be after the order date" /></Tile>
                    <Tile name="disabled"><DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-04" disabled /></Tile>
                    <Tile name="changed"><DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-04" changed /></Tile>
                    <Tile name="locked"><DatePicker label="Created" locale="de-DE" defaultValue="2026-10-12" locked /></Tile>
                    <Tile name="small"><DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-04" size="small" /></Tile>
                    <Tile name="presence in end adornment">
                        <DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-04" endAdornment={<Avatar size="small" color="teal">JH</Avatar>} />
                    </Tile>
                    <Tile name="min / max: November 2026">
                        <DatePicker label="Delivery date" locale="de-DE" defaultValue="2026-11-17" minDate="2026-11-01" maxDate="2026-11-30" />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Other locale">
                <TileGrid>
                    <Tile name="en-US"><DatePicker label="Delivery date" locale="en-US" defaultValue="2026-11-04" /></Tile>
                    <Tile name="en-GB"><DatePicker label="Delivery date" locale="en-GB" defaultValue="2026-11-04" /></Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
