import type { Theme, ThemeOptions } from '@mui/material/styles';
import { createTheme } from '@mui/material/styles';
import { herpTokens } from 'herp-ui';

/**
 * @file The MUI theme of the parts not on herp-ui yet, built from herp-ui's tokens so they look like
 * the kit while the sweep replaces them: the kit's colours (blue text and lines in `primaryText`,
 * the light blue only as a button fill), surfaces, text and divider colours, the six text styles
 * (MUI's variants mapped as accepted 2026-11-06, weights 400/500 only), sentence-case buttons,
 * 4px corners, control borders at 3:1, the kit's tooltip and table head rule. Light and dark read the
 * matching token theme; `herpLight` / `herpDark` only add their dialog ground.
 */

declare module '@mui/material/styles' {
    interface Theme {
      type: "light" | "dark";
    }
    // allow configuration using `createTheme`
    interface ThemeOptions {
      type?: "light" | "dark";
    }

    interface Palette {
        bar: Palette['primary'];
      }

      // allow configuration using `createTheme`
      interface PaletteOptions {
        bar?: PaletteOptions['primary'];
      }
  }

type Mode = Theme["palette"]["mode"];
type TextStyle = { size: string; lineHeight: string; weight: string; letterSpacing: string };

const { base } = herpTokens;

/** A kit text style as an MUI typography variant. */
function textStyle(style: TextStyle) {
    return {
        fontFamily: base.font.sans,
        fontSize: style.size,
        lineHeight: style.lineHeight,
        fontWeight: Number(style.weight),
        letterSpacing: style.letterSpacing,
    };
}

/** MUI theme options from the token theme of one colour mode. */
function kitThemeOptions(mode: Mode): ThemeOptions {
    const color = herpTokens.themes[mode].color;
    const text = base.text;
    return {
        palette: {
            mode,
            // MUI paints text, outlines, focus, checkboxes, tabs and progress in `primary.main`:
            // that is the kit's readable `primaryText`. The light blue fill stays for contained buttons (below).
            primary: { main: color.primaryText, contrastText: color.surface },
            secondary: { main: color.secondary, contrastText: color.onSecondary },
            error: { main: color.error },
            warning: { main: color.warning },
            info: { main: color.info },
            success: { main: color.success },
            background: { default: color.surface, paper: color.surfacePaper },
            text: { primary: color.text, secondary: color.textMuted, disabled: color.textDisabled },
            divider: color.divider,
            action: { hover: color.hover, selected: color.selectedTint, disabledBackground: color.disabledFill },
            bar: { main: color.bar, contrastText: color.onBar },
        },
        shape: { borderRadius: parseInt(base.radius.sm, 10) },
        typography: {
            fontFamily: base.font.sans,
            fontSize: parseInt(text.body.size, 10),
            fontWeightLight: 400,
            fontWeightRegular: 400,
            fontWeightMedium: 500,
            fontWeightBold: 500,
            h1: textStyle(text.title),
            h2: textStyle(text.title),
            h3: textStyle(text.title),
            h4: textStyle(text.title),
            h5: textStyle(text.heading),
            h6: textStyle(text.heading),
            subtitle1: textStyle(text.bodyStrong),
            subtitle2: textStyle(text.bodyStrong),
            body1: textStyle(text.body),
            body2: textStyle(text.body),
            button: { ...textStyle(text.bodyStrong), textTransform: "none" },
            caption: textStyle(text.caption),
            overline: { ...textStyle(text.label), textTransform: "none" },
        },
        components: {
            MuiInputLabel: { defaultProps: { size: "small" } },
            MuiTextField: { defaultProps: { size: "small" } },
            MuiSelect: { defaultProps: { size: "small" } },
            MuiButton: {
                defaultProps: { disableElevation: true },
                styleOverrides: {
                    // Contained primary: the kit's light blue fill with dark text, as herp-ui's Button.
                    containedPrimary: {
                        backgroundColor: color.primary,
                        color: color.onPrimary,
                        "&:hover": { backgroundColor: color.primaryFillHover },
                    },
                },
            },
            MuiOutlinedInput: {
                styleOverrides: {
                    notchedOutline: { borderColor: color.borderControl },
                    root: { "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: color.borderControlHover } },
                },
            },
            MuiTooltip: {
                styleOverrides: {
                    tooltip: { ...textStyle(text.caption), backgroundColor: color.tooltip, color: color.onTooltip },
                    arrow: { color: color.tooltip },
                },
            },
            MuiPaper: {
                // No white-ish overlay on raised surfaces in dark mode: the kit's dark surfaces are flat.
                styleOverrides: { root: { backgroundImage: "none" } },
            },
            MuiTableCell: {
                styleOverrides: {
                    root: {
                        "&.MuiTableCell-head": {
                            ...textStyle(text.label),
                            color: color.textMuted,
                            background: "none",
                            textAlign: "left",
                            borderBottom: `1px solid ${color.tableHeadRule}`,
                        },
                        "&.MuiTableCell-body": {
                            padding: 12,
                        }
                    }
                }
            },
        },
    };
}

export default function getTheme(mode: Mode = "light") {
    return createTheme({
        ...kitThemeOptions(mode),
        zIndex: {
            appBar: 1200,
            drawer: 1100,
        },
    });
}
