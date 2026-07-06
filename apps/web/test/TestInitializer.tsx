import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import herpLightTheme from '../src/ui/themes/herpLight';
import { QueryClient, QueryClientProvider, type QueryFunctionContext } from '@tanstack/react-query';
import Axios, { type AxiosRequestHeaders } from "axios";
import Config from '../src/Config';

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

function TestInitializer(props: {children:any}){
  return (
    <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={herpLightTheme}>
                <LocalizationProvider dateAdapter={AdapterDateFns} >
                <BrowserRouter>
                    {props.children}
                </BrowserRouter>
                </LocalizationProvider>
            </ThemeProvider>
    </QueryClientProvider>
  );
}

export default TestInitializer;
