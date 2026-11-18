import * as React from "react";
import { Switch } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Switch: off and on, small, disabled, and the boolean field's
 * look (decided 2026-11-06): the switch with its value word next to it, controlled.
 */

function BooleanFieldTile() {
    const [checked, setChecked] = React.useState(false);
    return (
        <Tile name="Boolean field: value word as label" note={`Value: ${String(checked)}`}>
            <Switch checked={checked} onCheckedChange={setChecked} label={checked ? "Yes" : "No"} aria-label="Protected from sync" />
        </Tile>
    );
}

export function SwitchSection() {
    return (
        <TileGroup title="States">
            <TileGrid>
                <Tile name="Off · on">
                    <Switch label="Off" />
                    <Switch defaultChecked label="On" />
                </Tile>
                <Tile name="small">
                    <Switch size="small" label="Off" />
                    <Switch size="small" defaultChecked label="On" />
                </Tile>
                <Tile name="disabled">
                    <Switch disabled label="Off" />
                    <Switch disabled defaultChecked label="On" />
                </Tile>
                <Tile name="Without visible label">
                    <Switch aria-label="Dark mode" />
                </Tile>
                <BooleanFieldTile />
            </TileGrid>
        </TileGroup>
    );
}
