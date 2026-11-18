import { herpTokens, type TokenGroup } from "../../src";
import { flattenTokens } from "../../src/tokens/renderTokensCss";
import { usePaneTheme } from "../settings";
import { TileGroup } from "../Tile";
import styles from "./TokensSection.module.css";

/**
 * @file Gallery section of the design tokens: a swatch per `--herp-color-*` token of the pane's
 * theme, the spacing scale and the six text styles. Everything is read from `herpTokens`, and the
 * custom property names come from `flattenTokens` — the rule that writes tokens.css — so a token
 * added in tokens.ts shows up here without touching the gallery. Swatches and samples paint through
 * `var(--herp-…)`, so they show what the browser resolves for the pane, not a copied value.
 */

/** The four leaves every text style has; `text.input` (size only) is not a text style. */
interface TextStyle {
    readonly size: string;
    readonly lineHeight: string;
    readonly weight: string;
    readonly letterSpacing: string;
}

type TextStyleProperty = keyof TextStyle;

interface TextStyleEntry {
    readonly key: string;
    readonly style: TextStyle;
    /** The custom property behind each leaf, e.g. `--herp-text-body-strong-line-height`. */
    readonly variables: Readonly<Record<TextStyleProperty, string>>;
}

/** `[name, value]` pairs of the spacing scale, smallest first (`0-5` sorts before `1`). */
const SPACING: ReadonlyArray<[string, string]> = flattenTokens(herpTokens.base.space, ["space"])
    .sort(([, a], [, b]) => Number.parseFloat(a) - Number.parseFloat(b));

function asTextStyle(value: string | TokenGroup): TextStyle | undefined {
    if (typeof value === "string") {
        return undefined;
    }
    const { size, lineHeight, weight, letterSpacing } = value;
    if (typeof size === "string" && typeof lineHeight === "string" && typeof weight === "string" && typeof letterSpacing === "string") {
        return { size, lineHeight, weight, letterSpacing };
    }
    return undefined;
}

/** The custom property of `text.<styleKey>.<property>`, named by flattenTokens. */
function textVariable(styleKey: string, style: TextStyle, property: TextStyleProperty): string {
    const [[name]] = flattenTokens({ [styleKey]: { [property]: style[property] } }, ["text"]);
    return name;
}

function textStyles(): TextStyleEntry[] {
    const text: TokenGroup = herpTokens.base.text;
    const entries: TextStyleEntry[] = [];
    for (const [key, value] of Object.entries(text)) {
        const style = asTextStyle(value);
        if (style) {
            entries.push({
                key,
                style,
                variables: {
                    size: textVariable(key, style, "size"),
                    lineHeight: textVariable(key, style, "lineHeight"),
                    weight: textVariable(key, style, "weight"),
                    letterSpacing: textVariable(key, style, "letterSpacing"),
                },
            });
        }
    }
    return entries;
}

const TEXT_STYLES: ReadonlyArray<TextStyleEntry> = textStyles();

export function TokensSection() {
    const theme = usePaneTheme();
    const colors = flattenTokens(herpTokens.themes[theme].color, ["color"]);

    return (
        <>
            <TileGroup title={`Colours (${theme} theme)`}>
                <ul className={styles.swatches}>
                    {colors.map(([name, value]) => (
                        <li key={name} className={styles.swatch}>
                            <span className={styles.swatchColor} style={{ backgroundColor: `var(${name})` }} />
                            <span className={styles.swatchText}>
                                <code className={styles.tokenName}>{name}</code>
                                <span className={styles.tokenValue}>{value}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </TileGroup>
            <TileGroup title="Spacing">
                <ul className={styles.rows}>
                    {SPACING.map(([name, value]) => (
                        <li key={name} className={styles.spacingRow}>
                            <span className={styles.swatchText}>
                                <code className={styles.tokenName}>{name}</code>
                                <span className={styles.tokenValue}>{value}</span>
                            </span>
                            <span className={styles.spacingBar} style={{ width: `var(${name})` }} />
                        </li>
                    ))}
                </ul>
            </TileGroup>
            <TileGroup title="Text styles">
                <ul className={styles.rows}>
                    {TEXT_STYLES.map(({ key, style, variables }) => (
                        <li key={key} className={styles.textRow}>
                            <p
                                className={styles.textSample}
                                style={{
                                    fontSize: `var(${variables.size})`,
                                    lineHeight: `var(${variables.lineHeight})`,
                                    fontWeight: `var(${variables.weight})`,
                                    letterSpacing: `var(${variables.letterSpacing})`,
                                }}
                            >
                                {key} — Order 2026-0042 ships on Friday
                            </p>
                            <span className={styles.tokenValue}>
                                {`${style.size} / ${style.lineHeight} · weight ${style.weight} · letter-spacing ${style.letterSpacing} · `}
                                <code className={styles.tokenName}>{variables.size.replace(/-size$/, "-*")}</code>
                            </span>
                        </li>
                    ))}
                </ul>
            </TileGroup>
        </>
    );
}
