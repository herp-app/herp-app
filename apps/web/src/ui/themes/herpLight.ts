import type { Theme } from '@mui/material/styles';
import { createTheme } from '@mui/material/styles';
import herpGeneralTheme from "./herpGeneral";

/**
 * @file The light MUI theme: herp-ui's light tokens (herpGeneral), dialogs on the page ground.
 */

const colors: Theme = herpGeneralTheme("light");

const herpLight: Theme = createTheme(colors, {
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

export default herpLight;
