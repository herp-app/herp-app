import type { IMenu } from 'herp-types';
import { useEffect, useRef } from 'react';
import ListMenu from './list/ListMenu';
import { useAtomValue, useSetAtom } from 'jotai';
import { menusAtom } from './MenuContext';
import useConfiguration from '../../utils/useConfiguration';
import useSystemEvents from '../../utils/socket/useSystemEvents';

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

const Menu = (props: MenuProps) => {
    const menus = useAtomValue(menusAtom);
    const setMenus = useSetAtom(menusAtom);
    const {startItemHid, maxDepth} = props;

    const {data: menuConfiguration, refetch: reloadMenu} = useConfiguration<Array<IMenu>>("/menus");
    const lastUpdateEvent = useRef<string>();

    // Load all menus on rendering from backend
    useEffect(() => {
        if (!menuConfiguration) return;
        setMenus(menuConfiguration);
    }, [menuConfiguration, setMenus]);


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