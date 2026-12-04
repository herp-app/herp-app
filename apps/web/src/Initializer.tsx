import type { IDataContextData } from 'herp-types';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import type { Theme } from '@mui/material/styles';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import { useThemeDetector } from "./utils/useThemeDetector";
import { DataContextProvider } from './app/dataContext/DataContext';
import SessionScope from './app/SessionScope';
import CurrentUserContextPublisher from './app/dataContext/CurrentUserContextPublisher';
import CurrentTenantContextPublisher from './app/dataContext/CurrentTenantContextPublisher';
import DisplayTimeZonePublisher from './app/dataContext/DisplayTimeZonePublisher';
import herpLightTheme from './ui/themes/herpLight';
import herpDarkTheme from './ui/themes/herpDark';
import { useDocumentTheme } from './ui/themes/useDocumentTheme';
import { FormLayoutFormInfoProvider } from './components/layout/LayoutFormInfoContext';
import { TranslationProvider } from './components/translation/Translation';
import { QueryClientProvider } from '@tanstack/react-query';
import Axios from "axios";
import { queryClient } from './utils/queryClient';
import generateTemporaryHid from './utils/generateTemporaryHid';
import { getMenuActionSchema } from './components/menus/getMenuActionSchema';
import { SystemLogMessagesProvider } from './components/systemLogMessages/SystemLogMessagesContext';

/**
 * @file The provider stack every web entry renders inside: react-query, session scope, system log
 * messages, the root DataContext with the current user and tenant, the display zone, theme, date
 * localization, router, translations and form layout info. The desktop app uses the defaults; the mobile entry
 * passes its own theme and a local-only root context (`rootSync={false}`). The resolved theme's
 * mode is also set on `<html data-theme>` for herp-ui.
 */

Axios.defaults.withCredentials = true;

const initialRootContextData: IDataContextData = {
    action: {
        values: {_hid: ""},
        schema: getMenuActionSchema(),
    },
    contentId: {
        values: {_hid: ""},
        schema: {
            contentId: {
                _hid: generateTemporaryHid("Field__string"),
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'contentId',
                label: 'Content ID',
            }
        },
    },
};

type InitializerProps = {
    children: React.ReactNode;
    /** Fixed theme for an entry that does not follow the OS colour scheme (the
     *  mobile entry). Omitted: light/dark follows the system preference. */
    theme?: Theme;
    /** Whether the root DataContext syncs with the server (`/context/root`
     *  socket). Omitted: syncs everywhere except /install. */
    rootSync?: boolean;
};

/**
 * @param props 
 */
function Initializer(props: InitializerProps) {
  const darkMode = useThemeDetector();

    // /install runs unauthenticated. Keep the root DataContext local-only —
    // skipping `root` flag avoids opening the auth-protected /context/root socket.
    const isInstallPath = typeof window !== "undefined" && window.location.pathname === "/install";
    const rootSync = props.rootSync ?? !isInstallPath;
    const theme = props.theme ?? (darkMode ? herpDarkTheme : herpLightTheme);
    // herp-ui reads the mode from <html data-theme>; the mobile entry's fixed theme is dark-based.
    useDocumentTheme(theme.palette.mode);

    return (
        <QueryClientProvider client={queryClient}>
            {/* Everything below is scoped to the current session: signing out
                swaps the jotai store and remounts the subtree. */}
            <SessionScope>
                <SystemLogMessagesProvider>
                <DataContextProvider contextName="root" root={rootSync} initialData={initialRootContextData}>
                        {/* Publishes the logged-in user into the root `currentUser`
                            context (visible everywhere via merged-chain resolution). */}
                        <CurrentUserContextPublisher />
                        {/* Publishes the tenant selected in the UI into the root
                            `currentTenant` context (assortment defaults/filters). */}
                        <CurrentTenantContextPublisher />
                        {/* Sets the display zone for all dates (user, then tenant, then UTC).
                            Once here, so the tenant list is asked for once. */}
                        <DisplayTimeZonePublisher />
                        <ThemeProvider theme={theme}>
                            <LocalizationProvider dateAdapter={AdapterDateFns} >
                                <BrowserRouter>
                                    <TranslationProvider enabled={true}>
                                        <FormLayoutFormInfoProvider>
                                                {props.children}
                                        </FormLayoutFormInfoProvider>
                                    </TranslationProvider>
                                </BrowserRouter>
                            </LocalizationProvider>
                    </ThemeProvider>
                </DataContextProvider>
                </SystemLogMessagesProvider>
            </SessionScope>
        </QueryClientProvider>
    );
}

export default Initializer;
export {
    queryClient
};
