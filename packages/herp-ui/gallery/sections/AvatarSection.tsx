import { ACCENT_COLORS, Avatar, AvatarGroup, Icon } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";

/**
 * @file Gallery section of the herp-ui Avatar: the accent palette (the colour field's presets) with
 * an icon and with initials, freely picked colours with their automatic text colour, the sizes and
 * shapes, an image with its fallback, and AvatarGroup folding the rest into "+N".
 */

/** A small picture for the image avatar, inline so the gallery needs no file. */
const PICTURE = "data:image/svg+xml;utf8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><rect width='40' height='40' fill='#cfe3ee'/>"
    + "<circle cx='20' cy='16' r='7' fill='#5b8fae'/><rect x='8' y='26' width='24' height='10' rx='5' fill='#5b8fae'/></svg>",
);

/** Colours someone could pick freely; the text on them turns white or near-black by itself. */
const PICKED: ReadonlyArray<string> = ["#ffeb3b", "#7b1fa2", "#00bcd4", "#ff5722", "#cddc39", "#263238"];

/** Icons of the his personas, for the palette tiles. */
const ICONS: Readonly<Record<string, string>> = {
    primary: "home",
    secondary: "web",
    amber: "factory",
    grey: "storage",
    teal: "backup",
};

export function AvatarSection() {
    return (
        <>
            <TileGroup title="Accent palette (personas, users)">
                <TileGrid width="narrow">
                    {ACCENT_COLORS.map((color) => (
                        <Tile key={color} name={color}>
                            <Avatar color={color}><Icon name={ICONS[color] ?? "person"} size="md" /></Avatar>
                            <Avatar color={color} size="small">JH</Avatar>
                        </Tile>
                    ))}
                    <Tile name="default (neutral)">
                        <Avatar><Icon name="person" size="md" /></Avatar>
                        <Avatar size="small">JH</Avatar>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Freely picked colours (colour picker)">
                <TileGrid width="narrow">
                    {PICKED.map((color) => (
                        <Tile key={color} name={color}>
                            <Avatar color={color}><Icon name="home" size="md" /></Avatar>
                            <Avatar color={color} size="small">JH</Avatar>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Sizes and shapes">
                <TileGrid>
                    <Tile name="xsmall 20 · small 24 · medium 32 · large 40">
                        <Avatar size="xsmall" color="primary">JH</Avatar>
                        <Avatar size="small" color="primary">JH</Avatar>
                        <Avatar color="primary">JH</Avatar>
                        <Avatar size="large" color="primary">JH</Avatar>
                    </Tile>
                    <Tile name="circular · rounded · square">
                        <Avatar color="teal"><Icon name="business" size="md" /></Avatar>
                        <Avatar color="teal" variant="rounded"><Icon name="business" size="md" /></Avatar>
                        <Avatar color="teal" variant="square"><Icon name="business" size="md" /></Avatar>
                    </Tile>
                    <Tile name="Image, and a broken image with its fallback">
                        <Avatar size="large" variant="rounded" src={PICTURE} alt="Product picture">P</Avatar>
                        <Avatar size="large" src="/does-not-exist.png" alt="Missing">JH</Avatar>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="AvatarGroup">
                <TileGrid>
                    <Tile name="max={4}, six people editing">
                        <AvatarGroup max={4} size="small">
                            <Avatar size="small" color="primary">JH</Avatar>
                            <Avatar size="small" color="secondary">AK</Avatar>
                            <Avatar size="small" color="amber">MS</Avatar>
                            <Avatar size="small" color="teal">LB</Avatar>
                            <Avatar size="small" color="pink">TW</Avatar>
                            <Avatar size="small" color="green">RN</Avatar>
                        </AvatarGroup>
                    </Tile>
                    <Tile name="Two people">
                        <AvatarGroup>
                            <Avatar color="indigo">JH</Avatar>
                            <Avatar color="brown">AK</Avatar>
                        </AvatarGroup>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
