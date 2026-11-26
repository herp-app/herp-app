import * as React from "react";
import { Autocomplete, DatePicker, FieldHighlight, Select, TextField } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui FieldHighlight: the ring in an accent colour around the box of
 * every kit field inside it (TextField, Select, Autocomplete, DatePicker), as a form draws it while
 * another person works in the field; several palette keys; the field's own focus ring winning while it
 * has focus; and a nested FieldHighlight without a colour clearing it.
 */

const UNITS = [
    { value: "pc", label: "Piece" },
    { value: "m", label: "Metre" },
];

const COUNTRIES = ["Germany", "Austria", "Switzerland"];

export function FieldHighlightSection() {
    const [quantity, setQuantity] = React.useState("3");
    return (
        <>
            <TileGroup title="Every kit field inside it">
                <TileGrid>
                    <Tile name="TextField">
                        <FieldHighlight color="teal">
                            <TextField label="Minimum order quantity" value={quantity} onValueChange={setQuantity} endAdornment="pc" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="Select">
                        <FieldHighlight color="teal">
                            <Select label="Unit" options={UNITS} defaultValue="pc" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="Autocomplete">
                        <FieldHighlight color="teal">
                            <Autocomplete<string> label="Country" options={COUNTRIES} defaultValue="Germany" openLabel="Show options" clearLabel="Clear" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="DatePicker">
                        <FieldHighlight color="teal">
                            <DatePicker label="Due" defaultValue="2026-12-04" />
                        </FieldHighlight>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Colours, focus and clearing">
                <TileGrid>
                    <Tile name="secondary">
                        <FieldHighlight color="secondary">
                            <TextField label="Weight" defaultValue="0" endAdornment="g" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="pink">
                        <FieldHighlight color="pink">
                            <TextField label="Weight" defaultValue="0" endAdornment="g" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="Own focus wins (click in)">
                        <FieldHighlight color="green">
                            <TextField label="Note" defaultValue="Click me" />
                        </FieldHighlight>
                    </Tile>
                    <Tile name="Nested without colour: no ring">
                        <FieldHighlight color="teal">
                            <FieldHighlight>
                                <TextField label="Street" defaultValue="Main St" />
                            </FieldHighlight>
                        </FieldHighlight>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
