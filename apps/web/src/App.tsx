import UserMenu from './components/user/UserMenu';
import AppLayout from './app/AppLayout';
import Menu from './components/menus/Menu';

import MenuAdmin from './sections/admin/MenuAdmin';
import { useAtomValue } from 'jotai';
import { personaAtom } from './app/AppContext';
import PersonaSwitcher from './components/app/PersonaSwitcher';
import TenantSwitcher from './components/app/TenantSwitcher';
import TenantHeaderInterceptor from './components/app/TenantHeaderInterceptor';
import useLiveQueryRefresh from './app/useLiveQueryRefresh';
import SystemLogMessagesBar from './components/systemLogMessages/SystemLogMessagesBar';
import SystemLogMessagesInterceptor from './components/systemLogMessages/SystemLogMessagesInterceptor';
import { Stack } from '@mui/material';
import CommandPalette from './components/palette/CommandPalette';
import PaletteTrigger from './components/palette/PaletteTrigger';
import ModalRoot from './app/modal/ModalRoot';
import { RecordModalHost } from './components/records/openRecord';
import { FileViewerHost } from './components/assets/openFile';
import InboxButton from './components/inbox/InboxButton';
import WorkflowNavigateSync from './components/workflowNavigation/WorkflowNavigateSync';
import WorkflowMessageSync from './components/workflowNavigation/WorkflowMessageSync';

/**
 * @file The desktop app shell: app bar (tenant switcher under the logo, persona switcher, command
 * palette, inbox for tasks and notifications, user menu), persona menus, modals and the desktop-only
 * workflow navigation and message syncs. Server-driven refetches come from useLiveQueryRefresh, shared with the mobile entry.
 */

const App = () => {
    const persona = useAtomValue(personaAtom);

    // Content + configuration refetches on server events (shared with the mobile entry).
    useLiveQueryRefresh();

  return (<>
    <SystemLogMessagesInterceptor />
    <TenantHeaderInterceptor />
    <AppLayout
        barRight={
            <Stack direction="row" spacing={1} alignItems="center">
                <InboxButton />
                <UserMenu />
            </Stack>
        }
        barBrand={<TenantSwitcher />}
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
    <RecordModalHost />
    <FileViewerHost />
    <SystemLogMessagesBar />
  </>)
}

export default App;
