import { herpTokens, Text, TEXT_VARIANT_STYLES, type TextColor, type TextLegacyVariant, type TextStyle } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./LayoutSection.module.css";

/**
 * @file Gallery section of the herp-ui Text: the six text styles with their token values, every MUI
 * variant name the configurations use and the style it lands on, the colour roles, and truncation.
 */

const STYLES: ReadonlyArray<{ style: TextStyle; sample: string; usage: string }> = [
    { style: "title", sample: "Order 2026-0142", usage: "Page title" },
    { style: "heading", sample: "Pricing", usage: "Card, dialog and section titles" },
    { style: "body", sample: "Müller Druckwaren GmbH · 5.000 pcs", usage: "Running text, values, tables" },
    { style: "bodyStrong", sample: "Create order", usage: "Table headers, button labels, emphasis" },
    { style: "label", sample: "Delivery date", usage: "Field labels, chips" },
    { style: "caption", sample: "Changed 2 hours ago", usage: "Helper text, timestamps, counts" },
];

const LEGACY: ReadonlyArray<TextLegacyVariant> = [
    "h1", "h2", "h3", "h4", "h5", "h6", "subtitle1", "subtitle2", "body1", "body2", "button", "overline",
];

const COLORS: ReadonlyArray<{ color: TextColor; name: string }> = [
    { color: "text", name: "text" },
    { color: "muted", name: "muted (was text.secondary)" },
    { color: "disabled", name: "disabled" },
    { color: "primary", name: "primary (readable blue)" },
    { color: "error", name: "error" },
    { color: "warning", name: "warning" },
    { color: "success", name: "success" },
];

/** "14px / 20px · 500" from the tokens of a text style. */
function describeStyle(style: TextStyle): string {
    const values = herpTokens.base.text[style];
    return `${values.size} / ${values.lineHeight} · ${values.weight}`;
}

export function TextSection() {
    return (
        <>
            <TileGroup title="Text styles">
                <TileGrid>
                    {STYLES.map(({ style, sample, usage }) => (
                        <Tile key={style} name={`${style} · ${describeStyle(style)}`} note={usage}>
                            <Text variant={style} component="span">{sample}</Text>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="MUI variant names (yml)">
                <TileGrid>
                    {LEGACY.map((variant) => (
                        <Tile key={variant} name={`${variant} → ${TEXT_VARIANT_STYLES[variant]}`}>
                            <Text variant={variant} component="span">Delivery address</Text>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Colours">
                <TileGrid>
                    {COLORS.map(({ color, name }) => (
                        <Tile key={color} name={name}>
                            <Text color={color} component="span">The order ships on 04.11.2026.</Text>
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="Truncation and alignment">
                <TileGrid>
                    <Tile name="noWrap">
                        <Text noWrap className={styles.fill}>Beschriftung Ethernet Kabel, 57+Lam., 52 Stk., Aufkleber bedruckt und laminiert</Text>
                    </Tile>
                    <Tile name={"align=\"right\""}>
                        <Text align="right" className={styles.fill}>1.240,00 €</Text>
                    </Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
