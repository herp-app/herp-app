import UserMenu from './components/user/UserMenu';
import AppLayout from './app/AppLayout';
import Menu from './components/menus/Menu';

import MenuAdmin from './sections/admin/MenuAdmin';
import { useAtomValue } from 'jotai';
import { personaAtom } from './app/AppContext';
import { useQueryClient } from '@tanstack/react-query';
import PersonaSwitcher from './components/app/PersonaSwitcher';
import TenantSwitcher from './components/app/TenantSwitcher';
import TenantHeaderInterceptor from './components/app/TenantHeaderInterceptor';
import useSystemEvents from './utils/socket/useSystemEvents';
import SystemLogMessagesBar from './components/systemLogMessages/SystemLogMessagesBar';
import SystemLogMessagesInterceptor from './components/systemLogMessages/SystemLogMessagesInterceptor';
import { Stack } from '@mui/material';
import CommandPalette from './components/palette/CommandPalette';
import PaletteTrigger from './components/palette/PaletteTrigger';
import ModalRoot from './app/modal/ModalRoot';
import TaskInboxButton from './components/workflowTasks/TaskInboxButton';
import WorkflowNavigateSync from './components/workflowNavigation/WorkflowNavigateSync';
import WorkflowMessageSync from './components/workflowNavigation/WorkflowMessageSync';

const App = () => {
    const persona = useAtomValue(personaAtom);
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

    // When a Display config updates on the backend (designer save → MigrationService
    // emits a `config:display` event), refetch every `/displays/<id>` query bound
    // to that id so rendered displays reflect the change without a reload.
    useSystemEvents(["config", "display"], ["update", "delete"], (event) => {
        const hid = (event.payload as { data?: unknown } | undefined)?.data;
        if (typeof hid !== "string") return;
        queryClient.refetchQueries({ queryKey: [`/displays/${hid}`], exact: false });
    });

  return (<>
    <SystemLogMessagesInterceptor />
    <TenantHeaderInterceptor />
    <AppLayout
        barRight={
            <Stack direction="row" spacing={1} alignItems="center">
                <TenantSwitcher />
                <TaskInboxButton />
                <UserMenu />
            </Stack>
        }
        barLeft={<PersonaSwitcher />}
        barCenter={<PaletteTrigger />}
        menuPrimary={
            persona && persona.name === "administration"
                ? <MenuAdmin startItemHid={persona.primaryMenu} />
                : persona ? <Menu startItemHid={persona?.primaryMenu} maxDepth={4} />
                : <></>
        }
    />
    <WorkflowNavigateSync />
    <WorkflowMessageSync />
    <CommandPalette />
    <ModalRoot />
    <SystemLogMessagesBar />
  </>)
}

export default App;
