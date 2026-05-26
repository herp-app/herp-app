import type { Theme } from '@mui/material/styles';
import { createTheme } from '@mui/material/styles';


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

export default function getTheme(mode: Theme["palette"]["mode"] = "light") {
    return createTheme({
        palette: {
            mode,
        },
        zIndex: {
            appBar: 1200,
            drawer: 1100,
        },
        components: {
            MuiInputLabel: {
                defaultProps: {
                    size: "small",
                }
            },
            MuiTextField: {
                defaultProps: {
                    size: "small",
                }
            },
            MuiSelect: {
                defaultProps: {
                    size: "small",
                }
            },
            MuiTableCell: {
                styleOverrides: {
                    root: {
                        "&.MuiTableCell-head": {
                            background: "none",
                            textAlign: "left",
                            borderBottom: "1px solid #000",
                        },
                        "&.MuiTableCell-body": {
                            padding: 12,
                        }
                    }
                }
            },
        }
    });
} 