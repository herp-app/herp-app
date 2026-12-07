import * as React from "react";
import { Icon, ToggleButton, ToggleButtonGroup } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui ToggleButtonGroup: one choice of a few options as text
 * (a region's layout and gap in the layout designer), as icons (a preview width), medium size,
 * disabled.
 */

function TextTile() {
    const [layout, setLayout] = React.useState("stack");
    const [gap, setGap] = React.useState("md");
    return (
        <Tile name="Text options (layout, gap)" note={`${layout} · ${gap}`}>
            <ToggleButtonGroup value={layout} onChange={setLayout} aria-label="Layout">
                <ToggleButton value="stack">stack</ToggleButton>
                <ToggleButton value="grid">grid</ToggleButton>
            </ToggleButtonGroup>
            <ToggleButtonGroup value={gap} onChange={setGap} aria-label="Gap">
                {["none", "xs", "sm", "md", "lg"].map((entry) => <ToggleButton key={entry} value={entry}>{entry}</ToggleButton>)}
            </ToggleButtonGroup>
        </Tile>
    );
}

function IconTile() {
    const [width, setWidth] = React.useState("desktop");
    return (
        <Tile name="Icon options" note={width}>
            <ToggleButtonGroup value={width} onChange={setWidth} aria-label="Preview width">
                <ToggleButton value="phone" aria-label="Phone"><Icon name="smartphone" size="md" /></ToggleButton>
                <ToggleButton value="tablet" aria-label="Tablet"><Icon name="tablet" size="md" /></ToggleButton>
                <ToggleButton value="desktop" aria-label="Desktop"><Icon name="desktop_windows" size="md" /></ToggleButton>
            </ToggleButtonGroup>
        </Tile>
    );
}

function MediumTile() {
    const [mode, setMode] = React.useState("read");
    return (
        <Tile name={"size=\"medium\""} note={mode}>
            <ToggleButtonGroup value={mode} onChange={setMode} size="medium" aria-label="Mode">
                <ToggleButton value="read">Read</ToggleButton>
                <ToggleButton value="edit">Edit</ToggleButton>
            </ToggleButtonGroup>
        </Tile>
    );
}

export function ToggleButtonGroupSection() {
    return (
        <TileGroup title="One choice of a few options">
            <TileGrid>
                <TextTile />
                <IconTile />
                <MediumTile />
                <Tile name="disabled">
                    <ToggleButtonGroup value="grid" onChange={() => undefined} aria-label="Layout" disabled>
                        <ToggleButton value="stack">stack</ToggleButton>
                        <ToggleButton value="grid">grid</ToggleButton>
                    </ToggleButtonGroup>
                </Tile>
            </TileGrid>
        </TileGroup>
    );
}
