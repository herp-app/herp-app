import AdapterDateFns from '@mui/lab/AdapterMoment';
import LocalizationProvider from '@mui/lab/LocalizationProvider';
import { ThemeProvider } from '@mui/material/styles';
import { BrowserRouter } from "react-router-dom";
import herpLightTheme from '../src/ui/themes/herpLight';
import { UsersContextProvider } from '../src/components/user/UserContext';
import { AppProvider } from '../src/app/AppContext';

function TestInitializer(props: {children:any}){
  return (
    <AppProvider>
      <ThemeProvider theme={herpLightTheme}>
        <UsersContextProvider>
            <LocalizationProvider dateAdapter={AdapterDateFns} >
            <BrowserRouter>
                {props.children}
            </BrowserRouter>
            </LocalizationProvider>
            </UsersContextProvider>
        </ThemeProvider>
    </AppProvider>
  );
}

export default TestInitializer;
