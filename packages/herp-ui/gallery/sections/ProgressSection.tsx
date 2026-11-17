import * as React from "react";
import { Button, CircularProgress, LinearProgress, Text } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui LinearProgress and CircularProgress: busy (indeterminate) and
 * a value (determinate, with a slider-like button to step it), the colours, the circle at 40 / 20 /
 * 16px, and the inherit colour inside a contained button.
 */

export function ProgressSection() {
    const [value, setValue] = React.useState(35);
    const step = () => setValue((current) => (current >= 100 ? 0 : current + 15));
    return (
        <>
            <TileGroup title="LinearProgress">
                <TileGrid>
                    <Tile name="indeterminate"><LinearProgress aria-label="Loading" /></Tile>
                    <Tile name="determinate" note={`${value} %`}>
                        <LinearProgress variant="determinate" value={value} aria-label="Import" />
                        <Button size="small" variant="outlined" onClick={step}>Step</Button>
                    </Tile>
                    <Tile name="success / warning / error">
                        <LinearProgress variant="determinate" value={100} color="success" aria-label="Done" />
                        <LinearProgress variant="determinate" value={60} color="warning" aria-label="Slow" />
                        <LinearProgress variant="determinate" value={30} color="error" aria-label="Failed" />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="CircularProgress">
                <TileGrid width="narrow">
                    <Tile name="40px (default)"><CircularProgress aria-label="Loading" /></Tile>
                    <Tile name="20px"><CircularProgress size={20} aria-label="Loading" /></Tile>
                    <Tile name="16px"><CircularProgress size={16} aria-label="Loading" /></Tile>
                    <Tile name="determinate" note={`${value} %`}><CircularProgress variant="determinate" value={value} aria-label="Upload" /></Tile>
                    <Tile name="warning"><CircularProgress size={20} color="warning" aria-label="Waiting" /></Tile>
                    <Tile name="inherit in a button">
                        <Button variant="contained" startIcon={<CircularProgress size={16} color="inherit" aria-label="Saving" />}>Saving</Button>
                    </Tile>
                    <Tile name="beside text">
                        <CircularProgress size={16} aria-label="Loading" /><Text color="muted">Loading entries …</Text>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
