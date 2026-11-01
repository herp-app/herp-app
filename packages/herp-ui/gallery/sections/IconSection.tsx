import { herpTokens, Icon, type IconProps } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Icon: the three sizes (pixel values read from the tokens),
 * a handful of Material Icons names the app uses often, and an icon with an accessible label.
 */

type IconSize = NonNullable<IconProps["size"]>;

const SIZES: ReadonlyArray<{ size: IconSize; pixels: string }> = [
    { size: "sm", pixels: herpTokens.base.size.iconSm },
    { size: "md", pixels: herpTokens.base.size.iconMd },
    { size: "lg", pixels: herpTokens.base.size.iconLg },
];

/** Icons shown in every size row. */
const SIZE_SAMPLES: ReadonlyArray<string> = ["mail_outline", "search", "edit", "delete"];

const COMMON_NAMES: ReadonlyArray<string> = [
    "add",
    "edit",
    "delete",
    "save",
    "close",
    "check",
    "search",
    "mail_outline",
    "person",
    "settings",
    "calendar_today",
    "attach_file",
    "info",
    "warning",
    "more_vert",
    "arrow_back",
];

export function IconSection() {
    return (
        <>
            <TileGroup title="Sizes">
                <TileGrid>
                    {SIZES.map(({ size, pixels }) => (
                        <Tile key={size} name={`${size} · ${pixels}${size === "lg" ? " (default)" : ""}`}>
                            {SIZE_SAMPLES.map((name) => <Icon key={name} name={name} size={size} />)}
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Common names">
                <TileGrid width="narrow">
                    {COMMON_NAMES.map((name) => (
                        <Tile key={name} name={name}>
                            <Icon name={name} />
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Accessibility">
                <TileGrid>
                    <Tile name="Decorative (aria-hidden)">
                        <Icon name="info" />
                    </Tile>
                    <Tile name={"With label (role=\"img\")"}>
                        <Icon name="warning" label="Warning" />
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
