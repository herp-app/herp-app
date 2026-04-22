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
import NotificationBar from './components/notifications/NotificationBar';
import RouteActionMapper from './app/RouteActionMapper';
import TabDataContextBridge from './app/tabs/TabDataContextBridge';
import TabStateValidator from './app/tabs/TabStateValidator';
import ServerAvailabilityBar from './components/serverAvailability/ServerAvailabilityBar';

function App() {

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


