import { useEffect, useRef } from "react";
import IMenu from "../../components/menus/IMenu";
import ListMenu from "../../components/menus/list/ListMenu";
import useConfiguration from "../../utils/useConfiguration";
import adminMenuItems from "./adminMenuItems";
import { useMenuDispatch, useMenuState } from "../../components/menus/MenuContext";
import useSystemEvents from "../../utils/socket/useSystemEvents";

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

export default function MenuAdmin (props: MenuProps) {
    const {startItemHid, maxDepth} = props;
    const {menus} = useMenuState();
    const dispatch = useMenuDispatch();
    const lastUpdateEvent = useRef<string>();
    const {data: menusFromBackend, refetch: reloadMenusFromBackend} = useConfiguration<Array<IMenu>>("/menus");

    // Load all menus on rendering from backend
    useEffect(() => {
        if (!menusFromBackend) return;
        dispatch({
            type: "SET_MENUS", 
            menus: [
                ...menusFromBackend,
                ...adminMenuItems,
            ],
        });
    }, [dispatch, menusFromBackend]);

    // Reload menus when change event appears
    useSystemEvents("menus:update", (menusUpdateEvent) => {
        if (menusUpdateEvent && menusUpdateEvent.toString() !== lastUpdateEvent.current) {
            reloadMenusFromBackend();
            lastUpdateEvent.current = menusUpdateEvent.toString();
        }
    })
    return <ListMenu
        maxDepth={maxDepth ? maxDepth + 1 : undefined}
        menus={menus}
        hid={startItemHid}
    />
}