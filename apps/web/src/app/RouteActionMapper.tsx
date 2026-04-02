import type { IMenuAction, IPersona } from "herp-types";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMenuState } from "../components/menus/MenuContext";
import { getMenusFromPath, getPathFromMenu } from "../components/menus/MenuUtils";
import { getHid } from "../utils/helper";
import useConfiguration from "../utils/useConfiguration";
import { useAppDispatch, useAppState } from "./AppContext";
import { useActiveTab, useTabDispatch, useTabState } from "./tabs/TabContext";

export default function RouteActionMapper() {
    const { menus } = useMenuState();
    const tabState = useTabState();
    const activeTab = useActiveTab();
    const tabDispatch = useTabDispatch();
    const location = useLocation();
    const navigate = useNavigate();
    const { persona } = useAppState();
    const dispatch = useAppDispatch();
    const { data: personas } = useConfiguration<Array<IPersona>>("/personas");

    const lastNavigationRef = useRef<string>("");
    const lastTabSyncRef = useRef<string>("");

    // URL changed externally (browser back/forward, direct URL entry)
    useEffect(() => {
        if (menus.length === 0 || lastNavigationRef.current === location.pathname) return;
        lastNavigationRef.current = location.pathname;

        const path: Array<string> = location.pathname.replace(/^\//g, "").split("/");
        const menuOfPath = getMenusFromPath(menus, path);

        // Check if persona changed via first path element
        if (menuOfPath && menuOfPath.length > 0) {
            const personaMenu = menuOfPath[0];
            if ((!persona || getHid(persona?.primaryMenu) !== getHid(personaMenu)) && personas) {
                const personaToSet = personas.find(p => getHid(p.primaryMenu) === getHid(personaMenu));
                if (personaToSet) {
                    dispatch({ type: "APP_SET_PERSONA", persona: personaToSet });
                }
            }
        }

        if (menuOfPath && menuOfPath.length > 0) {
            const lastMenu = menuOfPath[menuOfPath.length - 1];
            const menuPath = getPathFromMenu(lastMenu, menus);
            const contentId = menuPath.length === path.length - 1 ? path[path.length - 1] : undefined;

            // Check if there's an existing tab matching this path
            const matchingTab = tabState.tabs.find(tab => {
                if (tab.action._hid !== lastMenu.action._hid) return false;
                if (contentId && tab.contentId !== contentId) return false;
                if (!contentId && tab.contentId) return false;
                return true;
            });

            if (matchingTab) {
                // Activate the matching tab
                tabDispatch({ type: "TAB_ACTIVATE", tabId: matchingTab.id });
            } else {
                // Navigate the active tab to this path
                tabDispatch({
                    type: "TAB_NAVIGATE",
                    action: lastMenu.action,
                    menuHid: lastMenu._hid,
                    contentId,
                });
            }

            lastTabSyncRef.current = `${lastMenu.action._hid}::${contentId ?? ""}`;
        }
    }, [menus, location, persona, dispatch, personas, tabState.tabs, tabDispatch]);

    // Active tab changed => update URL
    useEffect(() => {
        if (!activeTab || menus.length === 0) return;

        const syncKey = `${activeTab.action._hid}::${activeTab.contentId ?? ""}`;
        if (syncKey === lastTabSyncRef.current) return;
        lastTabSyncRef.current = syncKey;

        const menuWithAction = menus.find(menu => menu.action._hid === activeTab.action._hid);
        if (!menuWithAction) return;

        let itemPath = "/" + getPathFromMenu(menuWithAction, menus).join("/");
        if (activeTab.contentId) itemPath += `/${activeTab.contentId}`;

        if (lastNavigationRef.current !== itemPath) {
            lastNavigationRef.current = itemPath;
            navigate(itemPath);
        }
    }, [activeTab, menus, navigate]);

    return null;
}
