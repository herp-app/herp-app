// import AdapterDateFns from '@mui/lab/AdapterMoment';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import { useThemeDetector } from "./utils/useThemeDetector";
import { UsersContextProvider } from "./components/user/UserContext";
import { AppProvider } from './app/AppContext';
import WebSocket from './utils/WebSocket';
import { DataContextProvider } from './app/dataContext/DataContext';
import herpLightTheme from './ui/themes/herpLight';
import herpDarkTheme from './ui/themes/herpDark';
import { FormLayoutFormInfoProvider } from './components/layout/LayoutFormInfoContext';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend'
import { QueryClient, QueryClientProvider, QueryFunctionContext } from '@tanstack/react-query';
import Axios, { AxiosRequestHeaders } from "axios";
import Config from './Config';
import { IDataContextData } from './app/dataContext/IDataContext';
import generateTemporaryHid from './utils/generateTemporaryHid';
import { getMenuActionSchema } from './components/menus/IMenu';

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
            <DndProvider backend={HTML5Backend}>
                <AppProvider>
                    <UsersContextProvider>
                        <DataContextProvider root={true} initialData={initialRootContextData}>
                                <WebSocket />
                                <ThemeProvider theme={darkMode ? herpDarkTheme : herpLightTheme}>
                                    <LocalizationProvider dateAdapter={AdapterDateFns} >
                                        <BrowserRouter>
                                            <FormLayoutFormInfoProvider>
                                                    {props.children}
                                            </FormLayoutFormInfoProvider>
                                        </BrowserRouter>
                                    </LocalizationProvider>
                            </ThemeProvider>
                        </DataContextProvider>
                    </UsersContextProvider>
                </AppProvider>
            </DndProvider>
        </QueryClientProvider>
    );
}

export default Initializer;
export {
    queryClient
};
