import { Icon, IconButton, Tooltip, type IconButtonProps } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui IconButton: the tones, the sizes, disabled, the link variant
 * (`href`), and each wrapped in a Tooltip, which also gives the button its accessible name. Hover or
 * tab onto a button to see its tooltip.
 */

type Tone = NonNullable<IconButtonProps["color"]>;

const TONES: ReadonlyArray<{ tone: Tone; icon: string; title: string }> = [
    { tone: "default", icon: "edit", title: "Edit" },
    { tone: "primary", icon: "calculate", title: "Calculate price table" },
    { tone: "error", icon: "delete", title: "Delete" },
    { tone: "warning", icon: "sync_problem", title: "Sync conflict" },
    { tone: "inherit", icon: "more_vert", title: "More actions" },
];

export function IconButtonSection() {
    return (
        <>
            <TileGroup title="Tones (with tooltip)">
                <TileGrid width="narrow">
                    {TONES.map(({ tone, icon, title }) => (
                        <Tile key={tone} name={tone}>
                            <Tooltip title={title}>
                                <IconButton color={tone}><Icon name={icon} size="md" /></IconButton>
                            </Tooltip>
                            <IconButton color={tone} disabled aria-label={`${title} (disabled)`}><Icon name={icon} size="md" /></IconButton>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Sizes">
                <TileGrid width="narrow">
                    <Tile name="small · 32px">
                        <Tooltip title="Close"><IconButton size="small"><Icon name="close" size="md" /></IconButton></Tooltip>
                    </Tile>
                    <Tile name="medium · 36px">
                        <Tooltip title="Close"><IconButton><Icon name="close" size="md" /></IconButton></Tooltip>
                    </Tile>
                    <Tile name="large · 40px">
                        <Tooltip title="Notifications"><IconButton size="large"><Icon name="notifications_none" /></IconButton></Tooltip>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="As a link (href)">
                <TileGrid width="narrow">
                    <Tile name="mailto:">
                        <Tooltip title="Write e-mail">
                            <IconButton href="mailto:info@example.com"><Icon name="mail_outline" size="md" /></IconButton>
                        </Tooltip>
                    </Tile>
                    <Tile name={"target=\"_blank\""}>
                        <Tooltip title="Open website">
                            <IconButton href="https://example.com" target="_blank"><Icon name="language" size="md" /></IconButton>
                        </Tooltip>
                    </Tile>
                    <Tile name="Disabled link">
                        <IconButton href="mailto:" disabled aria-label="Write e-mail"><Icon name="mail_outline" size="md" /></IconButton>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
