import type { IMenu } from 'herp-types';
import { useEffect, useRef } from 'react';
import ListMenu from './list/ListMenu';
import { useAtomValue, useSetAtom } from 'jotai';
import { menusAtom, syncBackendMenusAtom } from './MenuContext';
import useConfiguration from '../../utils/useConfiguration';
import useSystemEvents from '../../utils/socket/useSystemEvents';

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

const Menu = (props: MenuProps) => {
    const menus = useAtomValue(menusAtom);
    const syncBackendMenus = useSetAtom(syncBackendMenusAtom);
    const {startItemHid, maxDepth} = props;

    const {data: menuConfiguration, refetch: reloadMenu} = useConfiguration<Array<IMenu>>("/menus");
    const lastUpdateEvent = useRef<string>();

    // Sync backend menus into the shared atom. A hard overwrite here used to
    // wipe the hardcoded admin menus that MenuAdmin contributes, so an admin
    // tab left open while a non-admin persona's sidebar rendered could no
    // longer resolve its menu (icon vanished, label fell back to "Tab").
    // syncBackendMenus replaces the backend-sourced menus (so deletions still
    // take effect) but preserves the statically-registered admin menus.
    useEffect(() => {
        if (!menuConfiguration) return;
        syncBackendMenus(menuConfiguration);
    }, [menuConfiguration, syncBackendMenus]);


    // Refetch on create/update/delete — the original subscription only
    // listened for `update`, so newly-created menus from the View
    // Designer (or any other create flow) never showed up in the
    // sidebar until a manual page reload.
    useSystemEvents(["menu"], ["create", "update", "delete"], (menusUpdateEvent) => {
        if (menusUpdateEvent.payload?.data && menusUpdateEvent.payload.data !== lastUpdateEvent.current) {
            reloadMenu();
            lastUpdateEvent.current = menusUpdateEvent.payload.data.toString();
        }
    });

    return <ListMenu maxDepth={maxDepth ? maxDepth + 1 : undefined} menus={menus} hid={startItemHid} />;

}

export default Menu;