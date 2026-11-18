import { Link, Stack, Text } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Link: the underline modes, the colours, a link inside running
 * text, text styles via `variant`, an external link, and the button form for actions without a URL.
 */

export function LinkSection() {
    return (
        <>
            <TileGroup title="Underline and colour">
                <TileGrid>
                    <Tile name={"underline=\"always\" (default)"}>
                        <Link href="#link">Order 2026-0142</Link>
                    </Tile>
                    <Tile name={"underline=\"hover\""}>
                        <Link href="#link" underline="hover">Order 2026-0142</Link>
                    </Tile>
                    <Tile name={"underline=\"none\""}>
                        <Link href="#link" underline="none">Order 2026-0142</Link>
                    </Tile>
                    <Tile name={"color=\"text\" · \"muted\" · \"inherit\""}>
                        <Stack direction="row" spacing={2} flexWrap="wrap">
                            <Link href="#link" color="text">Text</Link>
                            <Link href="#link" color="muted">Muted</Link>
                            <Text color="error" component="span"><Link href="#link" color="inherit">Inherit</Link></Text>
                        </Stack>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="In context">
                <TileGrid>
                    <Tile name="Inside running text">
                        <Text>Variant of <Link href="#link">Aufkleber bedruckt + laminiert</Link> (10-P00001).</Text>
                    </Tile>
                    <Tile name={"variant=\"bodyStrong\""}>
                        <Link href="#link" variant="bodyStrong" underline="hover">2026-0142</Link>
                    </Tile>
                    <Tile name={"target=\"_blank\""}>
                        <Link href="https://example.com" target="_blank">integrator.herp.app</Link>
                    </Tile>
                    <Tile name={"component=\"button\""}>
                        <Stack direction="row" spacing={2}>
                            <Link component="button" onClick={() => undefined}>Mark all as read</Link>
                            <Link component="button" disabled>Disabled</Link>
                        </Stack>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
