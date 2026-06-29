import type {IMenu} from "herp-types";
import { useEffect, useRef } from "react";
import ListMenu from "../../components/menus/list/ListMenu";
import useConfiguration from "../../utils/useConfiguration";
import adminMenuItems from "./adminMenuItems";
import { useAtomValue, useSetAtom } from "jotai";
import { menusAtom, registerStaticMenusAtom, syncBackendMenusAtom } from "../../components/menus/MenuContext";
import useSystemEvents from "../../utils/socket/useSystemEvents";

type MenuProps = {
    startItemHid: string;
    maxDepth?: number;
}

export default function MenuAdmin (props: MenuProps) {
    const {startItemHid, maxDepth} = props;
    const menus = useAtomValue(menusAtom);
    const registerStaticMenus = useSetAtom(registerStaticMenusAtom);
    const syncBackendMenus = useSetAtom(syncBackendMenusAtom);
    const lastUpdateEvent = useRef<string>();
    const {data: menusFromBackend, refetch: reloadMenusFromBackend} = useConfiguration<Array<IMenu>>("/menus");

    // Register the hardcoded admin menus as static (preserved across backend
    // syncs, so a non-admin sidebar's sync can't drop them), then sync the
    // backend menus. Register first so the sync sees the static hids and keeps
    // the admin menus.
    useEffect(() => {
        if (!menusFromBackend) return;
        registerStaticMenus(adminMenuItems);
        syncBackendMenus(menusFromBackend);
    }, [registerStaticMenus, syncBackendMenus, menusFromBackend]);

    // Refetch on create/update/delete — the original subscription only
    // listened for `update`, so newly-created menus (e.g. action menus
    // created from the View Designer) never showed up in the sidebar
    // until a manual page reload.
    useSystemEvents(["menu"], ["create", "update", "delete"], (menusUpdateEvent) => {
        if (menusUpdateEvent.payload?.data && menusUpdateEvent.payload.data !== lastUpdateEvent.current) {
            reloadMenusFromBackend();
            lastUpdateEvent.current = menusUpdateEvent.payload.data.toString();
        }
    });

    return <ListMenu
        maxDepth={maxDepth ? maxDepth + 1 : undefined}
        menus={menus}
        hid={startItemHid}
    />
}