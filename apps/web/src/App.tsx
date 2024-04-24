import UserMenu from './components/user/UserMenu';
import AppLayout from './app/AppLayout';
import Menu from './components/menus/Menu';
import Routing from './app/Routing';
import MenuAdmin from './sections/admin/MenuAdmin';
import { useAppState } from './app/AppContext';
import { useQueryClient } from '@tanstack/react-query';
import PersonaSwitcher from './components/app/PersonaSwitcher';
import { useSocket } from './utils/useSocket';
import { ISocketEventsClient, SystemEventServer, SystemEventsClient } from "herp-types";

type Tests = {affe: {update: boolean}};
const App = () => {
    const {persona} = useAppState();
    const queryClient = useQueryClient();

    /**
     * Global Stuff 
     */

    // When content updates from backend, clear all queries from cache with the url of the content
    // Consider: This handles not a reload when the contend appears inside a listing of a view. Each view must handle this by its own.
     useSocket<SystemEventServer, "content:update">((updateEvent) => {
        if (!updateEvent.id || !updateEvent.id.startsWith("Content__")) return;
        const [, bundle, entity] = updateEvent.id.split(".")[0].split("__");
        if (!bundle || !entity) return;
        
        const queryKey = [`/content/${bundle}/${entity}/${updateEvent.id}`];
        queryClient.refetchQueries({ queryKey, exact: false });


    }, "content:update", "/events");

  return (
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
    />)
}

export default App;
