import { useEffect, useRef } from 'react';
import IMenu from './IMenu';
import ListMenu from './list/ListMenu';
import { useMenuDispatch, useMenuState } from './MenuContext';
import { useWebSocket } from '../../utils/useWebSocket';
import useConfiguration from '../../utils/useConfiguration';

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

const Menu = (props: MenuProps) => {
    const {menus} = useMenuState();
    const dispatch = useMenuDispatch();
    const {startItemHid, maxDepth} = props;

    const {data: menuConfiguration, refetch: reloadMenu} = useConfiguration<Array<IMenu>>("/menus");
    const lastUpdateEvent = useRef<string>();

    // Load all menus on rendering from backend
    useEffect(() => {
        if (!menuConfiguration) return;
        dispatch({type: "SET_MENUS_COMPLETE", menus: menuConfiguration});
    }, [menuConfiguration, dispatch]);


    // Load all menus on rendering from backend
    useWebSocket<string, string>((menusUpdateEvent) => {
        if (menusUpdateEvent && menusUpdateEvent !== lastUpdateEvent.current) {
            reloadMenu();
            lastUpdateEvent.current = menusUpdateEvent;
        }
    }, "menus:update", "/events");

    return <ListMenu maxDepth={maxDepth ? maxDepth + 1 : undefined} menus={menus} hid={startItemHid} />;

}

export default Menu;