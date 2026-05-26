import type { Theme } from '@mui/material/styles';
import { blueGrey } from '@mui/material/colors';
import { createTheme } from '@mui/material/styles';
import herpGeneralTheme from "./herpGeneral";

const themeGeneral = herpGeneralTheme("light");

const colors: Theme = createTheme(themeGeneral, {
    palette: {
        primary: {
          main: "#73BBDC",
        },
        secondary: {
          main: "#328dc5",
        },
        background: {
            paper: "#F6F9FB",
        },
        bar: {
            main: blueGrey[200],
        },
        mode: 'light',
    },
  });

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