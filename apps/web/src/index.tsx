import { createRoot } from 'react-dom/client';
import "./index.css";
import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';

import AppGrid from './App';
import * as serviceWorker from './serviceWorker';
import Login from "./components/user/Login";
import Initializer from "./Initializer";
import { TranslationLoader } from "./components/translation/Translation";
import { MenuProvider } from "./components/menus/MenuContext";
import { NotificationProvider } from './components/notifications/NotificationContext';
import NotificationBar from './components/notifications/NotificationBar';
import RouteActionMapper from './app/RouteActionMapper';
import { TabProvider } from './app/tabs/TabContext';
import TabDataContextBridge from './app/tabs/TabDataContextBridge';
import TabStateValidator from './app/tabs/TabStateValidator';
import { ServerAvailabilityProvider } from './components/serverAvailability/ServerAvailabilityContext';
import ServerAvailabilityBar from './components/serverAvailability/ServerAvailabilityBar';

function App() {

    return (
      <Initializer>
            <ServerAvailabilityProvider>
            <ServerAvailabilityBar />
            <Login>

                {/* APP RELEVANT GLOBAL CONTEXTS */}
                <MenuProvider>
                <TabProvider>
                <TranslationLoader>
                <NotificationProvider>
                    <RouteActionMapper />
                    <TabDataContextBridge />
                    <TabStateValidator />
                    <AppGrid />
                    <NotificationBar />
                </NotificationProvider>
                </TranslationLoader>
                </TabProvider>
                </MenuProvider>

            </Login>
            </ServerAvailabilityProvider>
      </Initializer>
              
    );
};

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(<App />);

serviceWorker.unregister();


