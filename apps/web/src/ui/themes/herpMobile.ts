import type { Theme } from '@mui/material/styles';
import { createTheme } from '@mui/material/styles';
import herpDark from "./herpDark";

/**
 * @file MUI theme of the mobile entry, derived from herpDark.
 */

const BACKGROUND = "#000";
const PAPER = "#1C1C1E";

/**
 * Theme of the mobile entry (`/mobile.html`): always dark on a black page — the native shell
 * around it is black as well — with iOS-style grouped surfaces. Inputs render their text at
 * 16px because iOS zooms into any focused input below that size.
 */
const herpMobile: Theme = createTheme(herpDark, {
    palette: {
        background: {
            default: BACKGROUND,
            paper: PAPER,
        },
    },
    components: {
        MuiCssBaseline: {
            styleOverrides: {
                body: {
                    backgroundColor: BACKGROUND,
                },
            },
        },
        MuiInputBase: {
            styleOverrides: {
                input: {
                    fontSize: 16,
                },
            },
        },
        MuiDialog: {
            styleOverrides: {
                root: {
                    "> .MuiPaper-root": {
                        backgroundColor: PAPER,
                        backgroundImage: "none",
                    },
                },
            },
        },
    },
});

export default herpMobile;
