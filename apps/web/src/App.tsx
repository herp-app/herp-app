import UserMenu from './components/user/UserMenu';
import AppLayout from './app/AppLayout';
import Menu from './components/menus/Menu';
import Routing from './app/Routing';
import MenuAdmin from './sections/admin/MenuAdmin';
import { useAppState } from './app/AppContext';
import { useQueryClient } from '@tanstack/react-query';
import PersonaSwitcher from './components/app/PersonaSwitcher';
import useSystemEvents from './utils/socket/useSystemEvents';
import SystemLogMessagesBar from './components/systemLogMessages/SystemLogMessagesBar';
import SystemLogMessagesInterceptor from './components/systemLogMessages/SystemLogMessagesInterceptor';

const App = () => {
    const {persona} = useAppState();
    const queryClient = useQueryClient();

    /**
     * Global Stuff 
     */

    // When content updates from backend, clear all queries from cache with the url of the content
    // Consider: This handles not a reload when the contend appears inside a listing of a view. Each view must handle this by its own.
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (!updateEvent.payload?.content || !updateEvent.payload.content.startsWith("Content__")) return;
        const [, bundle, entity] = updateEvent.payload.content.split(".")[0].split("__");
        if (!bundle || !entity) return;
        
        const queryKey = [`/content/${bundle}/${entity}/${updateEvent.id}`];
        queryClient.refetchQueries({ queryKey, exact: false });
    });

  return (<>
    <SystemLogMessagesInterceptor />
    <AppLayout
        barRight={<UserMenu />}
        barLeft={<PersonaSwitcher />}
        menuPrimary={
            persona && persona.name === "administration"
                ? <MenuAdmin startItemHid={persona.primaryMenu} />
                : persona ? <Menu startItemHid={persona?.primaryMenu} maxDepth={4} />
                : <></>
        }
        content={<Routing /> }
    />
    <SystemLogMessagesBar />
  </>)
}

export default App;
