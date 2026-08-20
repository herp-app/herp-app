import type { IDataContextData } from 'herp-types';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import { useThemeDetector } from "./utils/useThemeDetector";
import { DataContextProvider } from './app/dataContext/DataContext';
import SessionScope from './app/SessionScope';
import CurrentUserContextPublisher from './app/dataContext/CurrentUserContextPublisher';
import CurrentTenantContextPublisher from './app/dataContext/CurrentTenantContextPublisher';
import herpLightTheme from './ui/themes/herpLight';
import herpDarkTheme from './ui/themes/herpDark';
import { FormLayoutFormInfoProvider } from './components/layout/LayoutFormInfoContext';
import { TranslationProvider } from './components/translation/Translation';
import { QueryClientProvider } from '@tanstack/react-query';
import Axios from "axios";
import { queryClient } from './utils/queryClient';
import generateTemporaryHid from './utils/generateTemporaryHid';
import { getMenuActionSchema } from './components/menus/getMenuActionSchema';
import { SystemLogMessagesProvider } from './components/systemLogMessages/SystemLogMessagesContext';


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

/**
 * @param props 
 */
function Initializer(props: { children: React.ReactNode}) {
  const darkMode = useThemeDetector();

    // /install runs unauthenticated. Keep the root DataContext local-only —
    // skipping `root` flag avoids opening the auth-protected /context/root socket.
    const isInstallPath = typeof window !== "undefined" && window.location.pathname === "/install";

    return (
        <QueryClientProvider client={queryClient}>
            {/* Everything below is scoped to the current session: signing out
                swaps the jotai store and remounts the subtree. */}
            <SessionScope>
                <SystemLogMessagesProvider>
                <DataContextProvider contextName="root" root={!isInstallPath} initialData={initialRootContextData}>
                        {/* Publishes the logged-in user into the root `currentUser`
                            context (visible everywhere via merged-chain resolution). */}
                        <CurrentUserContextPublisher />
                        {/* Publishes the tenant selected in the UI into the root
                            `currentTenant` context (assortment defaults/filters). */}
                        <CurrentTenantContextPublisher />
                        <ThemeProvider theme={darkMode ? herpDarkTheme : herpLightTheme}>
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
