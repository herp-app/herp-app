import * as React from "react";
import { Button, Icon, Stack, Tooltip, type ButtonProps } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Button: the three looks in every tone, the sizes, icons
 * before and after the label, disabled and loading (a click on "Save" shows the loading state for
 * two seconds), a disabled button that keeps its tooltip (focusableWhenDisabled), and full width.
 */

type Variant = NonNullable<ButtonProps["variant"]>;
type Tone = NonNullable<ButtonProps["color"]>;

const VARIANTS: ReadonlyArray<Variant> = ["contained", "outlined", "text"];
const TONES: ReadonlyArray<Tone> = ["primary", "error", "warning", "inherit"];

const LABELS: Readonly<Record<Tone, string>> = {
    primary: "Create order",
    error: "Delete variant",
    warning: "Recalculate",
    inherit: "Cancel",
};

function LoadingTile() {
    const [loading, setLoading] = React.useState(false);
    const onClick = (): void => {
        setLoading(true);
        window.setTimeout(() => setLoading(false), 2000);
    };
    return (
        <Tile name="Click: loading for 2s" note={loading ? "Saving…" : "Idle"}>
            <Button variant="contained" startIcon={<Icon name="save" size="md" />} loading={loading} onClick={onClick}>Save</Button>
            <Button variant="outlined" loading={loading} onClick={onClick}>Save &amp; back</Button>
        </Tile>
    );
}

export function ButtonSection() {
    return (
        <>
            {VARIANTS.map((variant) => (
                <TileGroup key={variant} title={`variant="${variant}"`}>
                    <TileGrid>
                        {TONES.map((tone) => (
                            <Tile key={tone} name={`color="${tone}"`}>
                                <Button variant={variant} color={tone}>{LABELS[tone]}</Button>
                                <Button variant={variant} color={tone} disabled>Disabled</Button>
                            </Tile>
                        ))}
                    </TileGrid>
                </TileGroup>
            ))}
            <TileGroup title="Sizes and icons">
                <TileGrid>
                    <Tile name="small · medium · large">
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <Button variant="contained" size="small">Small</Button>
                            <Button variant="contained">Medium</Button>
                            <Button variant="contained" size="large">Large</Button>
                        </Stack>
                    </Tile>
                    <Tile name="startIcon">
                        <Button variant="contained" startIcon={<Icon name="add" size="md" />}>Create order</Button>
                        <Button variant="outlined" startIcon={<Icon name="file_download" size="md" />}>Export</Button>
                    </Tile>
                    <Tile name="endIcon">
                        <Button endIcon={<Icon name="arrow_forward" size="md" />}>Next</Button>
                        <Button variant="text" color="inherit" startIcon={<Icon name="filter_list" size="md" />}>Filter</Button>
                    </Tile>
                    <Tile name="Long German label">
                        <Button variant="contained" startIcon={<Icon name="add" size="md" />}>Auftragsposition hinzufügen</Button>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Loading and width">
                <TileGrid>
                    <LoadingTile />
                    <Tile name="loading (fixed)">
                        <Button variant="contained" loading>Calculate</Button>
                        <Button variant="text" loading startIcon={<Icon name="calculate" size="md" />}>Calculate</Button>
                    </Tile>
                    <Tile name="disabled with a reason (focusableWhenDisabled)" note="Hover or tab to it">
                        <Tooltip title="Save the record first">
                            <Button startIcon={<Icon name="edit" size="md" />} disabled focusableWhenDisabled>Edit</Button>
                        </Tooltip>
                    </Tile>
                    <Tile name="fullWidth">
                        <Button variant="contained" fullWidth>Save &amp; back</Button>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
