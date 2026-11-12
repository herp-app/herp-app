import * as Colors from '@mui/material/colors';
import { isColorValue } from 'herp-types/utils';

/**
 * @file Turns a stored colour value (hex `#rrggbb`, a theme role like `primary` or a MUI colour
 * name like `red`) into a concrete hex, and picks a readable text colour on it. Used by layout
 * badges and vocabulary tag chips, so both show the same colour for the same value.
 */

const muiColors = Colors as unknown as { [key: string]: { [key: string | number]: string } | undefined };

/** The part of the MUI theme palette the theme roles resolve against. */
export interface IColorPalette {
    primary: { main: string };
    secondary: { main: string };
}

/**
 * The concrete hex of a colour value, or undefined when it is unset or unknown,
 * so the caller keeps its default styling. Only the values the core accepts
 * (see `isColorValue`) pass: the result goes into a style, so a stored value
 * like `#000;}body{...` must never reach it.
 */
export function resolveColorToHex(color: string | undefined | null, palette: IColorPalette): string | undefined {
    if (!isColorValue(color)) return undefined;
    if (color.startsWith('#')) return color;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[500];
    }
}

/** Black or white text, whichever reads better on the given hex background. */
export function contrastText(hex: string): string {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!match) return '#fff';
    const n = parseInt(match[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    // Perceived luminance (sRGB): dark text on light backgrounds, else white.
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? 'rgba(0,0,0,0.87)' : '#fff';
}
