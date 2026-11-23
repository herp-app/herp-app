import { FieldRow, FieldRowList, SectionCard, Text, TextField } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui FieldRowList: the list draws the lines between field rows
 * (none above the first, none under a SectionCard header), keeps a top-labelled row in the rhythm,
 * leaves content without a row unlined, draws nothing in edit mode, and a FieldRow alone has no line.
 */

export function FieldRowListSection() {
    return (
        <TileGroup title="Lines between rows, drawn by the list">
            <TileGrid>
                <Tile name="In a SectionCard">
                    <SectionCard icon="architecture" title="Architecture">
                        <FieldRowList>
                            <FieldRow label="Width">57 mm</FieldRow>
                            <FieldRow label="Height">52 mm</FieldRow>
                            <FieldRow label="Material">Polyester, white matte</FieldRow>
                        </FieldRowList>
                    </SectionCard>
                </Tile>
                <Tile name="A top label keeps the rhythm">
                    <FieldRowList>
                        <FieldRow label="Customer">Flamingo Wear</FieldRow>
                        <FieldRow label="Description" labelPlacement="top">Labels for charging cables, printed in two colours on both sides.</FieldRow>
                        <FieldRow label="Due">22.11.2026</FieldRow>
                    </FieldRowList>
                </Tile>
                <Tile name="Content without a row: no line">
                    <FieldRowList>
                        <FieldRow label="Status">Open</FieldRow>
                        <Text variant="caption" color="muted">A note between the rows</Text>
                        <FieldRow label="Team">Anna, Tom</FieldRow>
                    </FieldRowList>
                </Tile>
                <Tile name="Edit mode: no lines">
                    <FieldRowList>
                        <FieldRow label="Width" htmlFor="">
                            <TextField label="Width" hideLabel defaultValue="57" endAdornment="mm" />
                        </FieldRow>
                        <FieldRow label="Height" htmlFor="">
                            <TextField label="Height" hideLabel defaultValue="52" endAdornment="mm" />
                        </FieldRow>
                    </FieldRowList>
                </Tile>
                <Tile name="A FieldRow alone">
                    <FieldRow label="Width">57 mm</FieldRow>
                </Tile>
            </TileGrid>
        </TileGroup>
    );
}
