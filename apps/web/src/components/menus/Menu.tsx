import type { IMenu } from 'herp-types';
import { useEffect, useRef } from 'react';
import ListMenu from './list/ListMenu';
import { useAtomValue, useSetAtom } from 'jotai';
import { menusAtom, addMenusAtom } from './MenuContext';
import useConfiguration from '../../utils/useConfiguration';
import useSystemEvents from '../../utils/socket/useSystemEvents';

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

const Menu = (props: MenuProps) => {
    const menus = useAtomValue(menusAtom);
    const addMenus = useSetAtom(addMenusAtom);
    const {startItemHid, maxDepth} = props;

    const {data: menuConfiguration, refetch: reloadMenu} = useConfiguration<Array<IMenu>>("/menus");
    const lastUpdateEvent = useRef<string>();

    // Upsert backend menus into the shared atom (replace-by-hid, append new)
    // instead of overwriting it. A hard `setMenus` here wiped the hardcoded
    // admin menus that MenuAdmin contributes, so an admin tab left open while
    // a non-admin persona's sidebar rendered could no longer resolve its menu
    // (icon vanished, label fell back to "Tab"). Mirrors MenuAdmin's loader.
    useEffect(() => {
        if (!menuConfiguration) return;
        addMenus(menuConfiguration);
    }, [menuConfiguration, addMenus]);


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