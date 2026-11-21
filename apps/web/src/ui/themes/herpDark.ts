import type { Theme } from '@mui/material/styles';
import { createTheme } from '@mui/material/styles';
import herpGeneralTheme from "./herpGeneral";

/**
 * @file The dark MUI theme: herp-ui's dark tokens (herpGeneral), dialogs on the page ground.
 */

const colors: Theme = herpGeneralTheme("dark");

const herpDark: Theme = createTheme(colors, {
    components: {
        MuiDialog: {
            styleOverrides: {
                root: {
                    "> .MuiPaper-root": {
                        backgroundColor: colors.palette.background.default,
                        backgroundImage: "none",
                    },
                }
            }
        }
    }
});

export default herpDark;
