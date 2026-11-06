import type { ReactNode } from "react";
import { Grid, Stack, Text, type StackSpacing } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./LayoutSection.module.css";

/**
 * @file Gallery section of the herp-ui layout primitives: Stack in both directions with every spacing
 * step, alignment and wrapping, and the 12-column Grid with responsive spans. The grey boxes are
 * placeholders that only make the gaps visible.
 */

const SPACINGS: ReadonlyArray<StackSpacing> = [0.5, 1, 1.5, 2, 3, 4];

const PX: Readonly<Record<StackSpacing, string>> = { 0: "0", 0.5: "4px", 1: "8px", 1.5: "12px", 2: "16px", 3: "24px", 4: "32px" };

function Box({ children }: { children?: ReactNode }) {
    return <div className={styles.box}>{children}</div>;
}

export function LayoutSection() {
    return (
        <>
            <TileGroup title="Stack · column, spacing in MUI units">
                <TileGrid width="narrow">
                    {SPACINGS.map((spacing) => (
                        <Tile key={spacing} name={`spacing={${spacing}} · ${PX[spacing]}`}>
                            <Stack spacing={spacing} className={styles.fill}>
                                <Box />
                                <Box />
                                <Box />
                            </Stack>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Stack · row">
                <TileGrid>
                    <Tile name={"direction=\"row\" spacing={1}"}>
                        <Stack direction="row" spacing={1}>
                            <Box>One</Box>
                            <Box>Two</Box>
                            <Box>Three</Box>
                        </Stack>
                    </Tile>
                    <Tile name={"alignItems=\"center\""}>
                        <Stack direction="row" spacing={1} alignItems="center">
                            <div className={styles.tall}>Tall</div>
                            <Box>Centred</Box>
                        </Stack>
                    </Tile>
                    <Tile name={"justifyContent=\"space-between\""}>
                        <Stack direction="row" justifyContent="space-between" className={styles.fill}>
                            <Box>Start</Box>
                            <Box>End</Box>
                        </Stack>
                    </Tile>
                    <Tile name={"flexWrap=\"wrap\" spacing={1}"} note="The gap stays when the row wraps.">
                        <Stack direction="row" spacing={1} flexWrap="wrap">
                            {["Active", "Sale", "Purchase", "Production", "Archived", "Sample"].map((label) => <Box key={label}>{label}</Box>)}
                        </Stack>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Grid · 12 columns">
                <Stack spacing={2}>
                    <Text variant="caption" color="muted">
                        xs = from 0, sm = from 600px, md = from 900px, lg = from 1200px (window width). Resize the window to see the spans change.
                    </Text>
                    <Grid container spacing={2}>
                        <Grid item xs={12} md={4}><Box>xs 12 · md 4</Box></Grid>
                        <Grid item xs={12} md={4}><Box>xs 12 · md 4</Box></Grid>
                        <Grid item xs={12} md={4}><Box>xs 12 · md 4</Box></Grid>
                        <Grid item xs={6} lg={3}><Box>xs 6 · lg 3</Box></Grid>
                        <Grid item xs={6} lg={3}><Box>xs 6 · lg 3</Box></Grid>
                        <Grid item xs={12} sm={6} lg={6}><Box>xs 12 · sm 6</Box></Grid>
                    </Grid>
                    <Grid container spacing={1}>
                        <Grid item xs={8}>
                            <Grid container spacing={1}>
                                <Grid item xs={6}><Box>nested 6</Box></Grid>
                                <Grid item xs={6}><Box>nested 6</Box></Grid>
                            </Grid>
                        </Grid>
                        <Grid item xs={4}><Box>xs 4</Box></Grid>
                    </Grid>
                </Stack>
            </TileGroup>
        </>
    );
}
