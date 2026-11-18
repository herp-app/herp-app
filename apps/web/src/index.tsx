import React from 'react';
import { createRoot } from 'react-dom/client';
import "./index.css";
import "herp-ui/styles.css";
import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';

import AppGrid from './App';
import * as serviceWorker from './serviceWorker';
import Login from "./components/user/Login";
import Initializer from "./Initializer";
import { TranslationLoader } from "./components/translation/Translation";
import NotificationBar from './components/notifications/NotificationBar';
import RouteActionMapper from './app/RouteActionMapper';
import TabDataContextBridge from './app/tabs/TabDataContextBridge';
import TabStateValidator from './app/tabs/TabStateValidator';
import ServerAvailabilityBar from './components/serverAvailability/ServerAvailabilityBar';
import InstallSection from './sections/InstallSection';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useThemeDetector } from './utils/useThemeDetector';
import herpLightTheme from './ui/themes/herpLight';
import herpDarkTheme from './ui/themes/herpDark';
import { useDocumentTheme } from './ui/themes/useDocumentTheme';

/**
 * @file Entry script of the desktop page (`index.html`): loads the global styles (app CSS, herp-ui
 * tokens, Roboto) and renders either the unauthenticated /install shell or the app inside the
 * Initializer provider stack.
 */

/** Minimal shell for /install — bypasses Login, root DataContext (socket sync),
 *  the global TranslationLoader and the token-refresh flow. The install endpoints
 *  are public, so no auth setup is needed. */
function InstallApp() {
    const darkMode = useThemeDetector();
    const queryClient = React.useMemo(() => new QueryClient(), []);
    const theme = darkMode ? herpDarkTheme : herpLightTheme;
    useDocumentTheme(theme.palette.mode);
    return (
        <QueryClientProvider client={queryClient}>
            <ThemeProvider theme={theme}>
                <BrowserRouter>
                    <InstallSection />
                </BrowserRouter>
            </ThemeProvider>
        </QueryClientProvider>
    );
}

function App() {
    if (typeof window !== "undefined" && window.location.pathname === "/install") {
        return <InstallApp />;
    }

    return (
      <Initializer>
            <ServerAvailabilityBar />
            <Login>

                {/* APP RELEVANT GLOBAL CONTEXTS */}
                <TranslationLoader>
                    <RouteActionMapper />
                    <TabDataContextBridge />
                    <TabStateValidator />
                    <AppGrid />
                    <NotificationBar />
                </TranslationLoader>

            </Login>
      </Initializer>

    );
};

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(<App />);

serviceWorker.unregister();


