import { CssBaseline, GlobalStyles, ThemeProvider} from "@mui/material";
import herpLightTheme from './herpThemeLight.js';
import herpDarkTheme from './herpThemeDark.js';
import { useEffect, useState } from "react";

type HerpUiProps = {
  children: React.ReactNode;
};

const HerpUi = ({ children }: HerpUiProps) => {
    const darkMode = useThemeDetector();

    return <ThemeProvider theme={darkMode ? herpDarkTheme : herpLightTheme}>        
                <CssBaseline />
                <GlobalStyles
                    styles={{
                        body: { backgroundColor: "transparent" },
                    }}
                />
                {children}
            </ThemeProvider>
}

export const useThemeDetector = () => {
    const [isDarkTheme, setIsDarkTheme] = useState(false);  

    useEffect(() => {
        // detect window screen width function
        //@ts-ignore
        const getCurrentTheme = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
        setIsDarkTheme(getCurrentTheme());

    });

    const mqListener = (e: any) => {
        setIsDarkTheme(e.matches);
    };

    useEffect(() => {
        //@ts-ignore
        const darkThemeMq = window.matchMedia("(prefers-color-scheme: dark)");
        darkThemeMq.addEventListener("change", mqListener);
        return () => darkThemeMq.removeEventListener("change", mqListener);
      }, []);
      return isDarkTheme;

      
}

export default HerpUi;