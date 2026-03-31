import type { QueryFunctionContext } from '@tanstack/react-query';
import type { AxiosRequestHeaders } from "axios";
import type { IDataContextData } from 'herp-types';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import { useThemeDetector } from "./utils/useThemeDetector";
import { UsersProvider } from "./components/user/UserContext";
import { AppProvider } from './app/AppContext';
import { DataContextProvider } from './app/dataContext/DataContext';
import herpLightTheme from './ui/themes/herpLight';
import herpDarkTheme from './ui/themes/herpDark';
import { FormLayoutFormInfoProvider } from './components/layout/LayoutFormInfoContext';
import { TranslationProvider } from './components/translation/Translation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Axios from "axios";
import Config from './Config';
import generateTemporaryHid from './utils/generateTemporaryHid';
import { getMenuActionSchema } from './components/menus/getMenuActionSchema';
import { SystemLogMessagesProvider } from './components/systemLogMessages/SystemLogMessagesContext';


Axios.defaults.withCredentials = true;

const defaultQueryFn = async ({ queryKey, signal, meta }: QueryFunctionContext) => {
    if (!queryKey || (queryKey && queryKey.length === 0)) {
        throw new Error("No path is given");
    }
    const queryString = queryKey.slice(1, queryKey.length);
    const uri = `${queryKey[0]}${queryString.length > 0 ? "?" + queryString.join("&") : ""}`;
    
    const data = await Axios.get(
        `${Config.backend_uri}${uri}`, 
        {
            signal,
            headers: meta?.headers ? meta.headers as AxiosRequestHeaders : undefined,
        }
    );

    return data.data;
  };

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            queryFn: defaultQueryFn,
            refetchOnWindowFocus: false,
        },
    },
});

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

    

    return (
        <QueryClientProvider client={queryClient}>
                <SystemLogMessagesProvider>
                <AppProvider>
                    <UsersProvider>
                        <DataContextProvider contextName="root" root={true} initialData={initialRootContextData}>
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
                    </UsersProvider>
                </AppProvider>
                </SystemLogMessagesProvider>
        </QueryClientProvider>
    );
}

export default Initializer;
export {
    queryClient
};
