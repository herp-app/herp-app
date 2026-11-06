import { Button, Icon, IconButton, Tooltip, type TooltipPlacement } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Tooltip: the placements, a long label that wraps, a tooltip
 * on a labelled button, and a tooltip that is always open to judge its look without hovering.
 */

const PLACEMENTS: ReadonlyArray<TooltipPlacement> = ["top", "bottom", "left", "right", "top-start", "bottom-end"];

export function TooltipSection() {
    return (
        <>
            <TileGroup title="Placement (hover or tab)">
                <TileGrid width="narrow">
                    {PLACEMENTS.map((placement) => (
                        <Tile key={placement} name={placement}>
                            <Tooltip title={`Placement ${placement}`} placement={placement}>
                                <IconButton><Icon name="info" size="md" /></IconButton>
                            </Tooltip>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Content">
                <TileGrid>
                    <Tile name="Always open">
                        <Tooltip title="Open in split view" open placement="right">
                            <IconButton><Icon name="vertical_split" size="md" /></IconButton>
                        </Tooltip>
                    </Tile>
                    <Tile name="Long label wraps">
                        <Tooltip title="Recalculates every price break from the current calculation and overwrites manual prices.">
                            <IconButton><Icon name="calculate" size="md" /></IconButton>
                        </Tooltip>
                    </Tile>
                    <Tile name="On a labelled button">
                        <Tooltip title="Ctrl + S">
                            <Button variant="contained" startIcon={<Icon name="save" size="md" />}>Save</Button>
                        </Tooltip>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
