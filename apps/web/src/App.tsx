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
import { RecordModalHost } from './components/records/openRecord';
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

    // Configuration changes arrive under one source pattern — [type, bundle, name] — whatever wrote
    // them: a designer, an app delivering its bundle, or an operator editing a yml and asking for
    // a reload. The api rebuilds its registries before announcing, so an event means the new state
    // is there to be fetched. Necessary because useConfiguration holds every config query with
    // staleTime Infinity: without this nothing would ever refetch on its own.
    // Matched on the key's string prefix, not with queryKey: react-query compares key *elements*, so
    // ["/displays"] would never match a query keyed ["/displays/Display.123"] — and the per-object
    // queries are exactly the ones a rendered display or form is built from. Refetching a type's
    // whole family on one change of that type is deliberately blunt: config collections are small,
    // and under-refetching is unrecoverable here because useConfiguration never goes stale on its own.
    const refetchConfig = (collection: string) => () => {
        queryClient.refetchQueries({
            predicate: (query) => {
                const key = query.queryKey[0];
                return typeof key === "string" && (key === collection || key.startsWith(`${collection}/`));
            },
        });
    };

    const CHANGED = ["create", "update", "delete"];
    useSystemEvents(["display"], CHANGED, refetchConfig("/displays"));
    useSystemEvents(["view"], CHANGED, refetchConfig("/views"));
    useSystemEvents(["form"], CHANGED, refetchConfig("/forms"));
    useSystemEvents(["layout"], CHANGED, refetchConfig("/layouts"));
    useSystemEvents(["dashboard"], CHANGED, refetchConfig("/dashboards"));
    useSystemEvents(["persona"], CHANGED, refetchConfig("/personas"));

    // A field or entity change reaches further than its own collection: a form, display or view is
    // delivered with the entity *embedded* (FormResolver populates `output.entity` in full), so its
    // payload carries a copy of the field set. Refetching only /entities would leave a form
    // validating against a field the entity no longer has — and a required field with no widget to
    // fill makes the form unsavable with nothing to show for it.
    const refetchFieldConsumers = () => {
        refetchConfig("/entities")();
        refetchConfig("/fields")();
        refetchConfig("/forms")();
        refetchConfig("/displays")();
        refetchConfig("/views")();
    };
    useSystemEvents(["entity"], CHANGED, refetchFieldConsumers);
    useSystemEvents(["field"], CHANGED, refetchFieldConsumers);

    // An app that was installed, updated or re-registered delivers its widget types anew — above
    // all with a new bundle url (the url carries the installed version). Without the refetch a
    // rendered app widget kept the old url, and so the old bundle, until the page was reloaded.
    useSystemEvents(["app"], CHANGED, refetchConfig("/fieldWidgets/types"));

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
    <RecordModalHost />
    <SystemLogMessagesBar />
  </>)
}

export default App;
