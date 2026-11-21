import type { ColorAccentName } from 'herp-types/utils';
import { isColorValue, toColorValue } from 'herp-types/utils';

/**
 * @file Turns a stored colour (a herp-ui colour, a semantic name, an older MUI name or `#rrggbb`) into
 * what the web shows: the token colour of its herp-ui colour for swatches, dots, icons and lines
 * (`cssColorOf`), or the value a herp-ui chip or avatar takes (`chipColorOf`). Both check the value
 * with `isColorValue` first, so a value that is no colour never reaches a style. Every place that
 * shows a stored colour uses these helpers, so the same colour looks the same everywhere.
 */

/** The herp-ui colour each semantic name shows, as the herp-ui Chip maps them. */
const SEMANTIC_ACCENTS: Readonly<Record<string, ColorAccentName>> = {
    info: 'primary',
    success: 'green',
    warning: 'amber',
    error: 'red',
};

/**
 * The value a herp-ui chip or avatar takes for a stored colour: the colour in its current form (an
 * older MUI name becomes its herp-ui colour), or undefined when there is no colour or it is no colour.
 */
export function chipColorOf(value: unknown): string | undefined {
    const color = toColorValue(value);
    return isColorValue(color) ? color : undefined;
}

/**
 * The CSS colour of a stored colour: the token fill of its herp-ui colour, or the hex itself.
 * Undefined when there is no colour or it is no colour, so the caller keeps its neutral look.
 */
export function cssColorOf(value: unknown): string | undefined {
    const color = chipColorOf(value);
    if (color === undefined) return undefined;
    if (color.startsWith('#')) return color;
    const accent = Object.hasOwn(SEMANTIC_ACCENTS, color) ? SEMANTIC_ACCENTS[color] : color;
    return `var(--herp-color-accent-${accent}-fill)`;
}
