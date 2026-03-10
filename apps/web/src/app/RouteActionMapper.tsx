import type { IMenuAction, IPersona } from "herp-types";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMenuState } from "../components/menus/MenuContext";
import { getMenusFromPath, getPathFromMenu } from "../components/menus/MenuUtils";
import { getHid } from "../utils/helper";
import useConfiguration from "../utils/useConfiguration";
import { useAppDispatch, useAppState } from "./AppContext";
import { useDataContextById, useDataContextSet } from "./dataContext/DataContext";

let lastAction: IMenuAction;
let lastNavigation: string;

export default function RouteActionMapper() {
    const {menus} = useMenuState();
    const action = useDataContextById<IMenuAction>("action");
    const contentId = useDataContextById<{contentId: string, _hid: string}>("contentId");
    const [, setAction] = useDataContextSet<IMenuAction>("action");
    const [, setContentId] = useDataContextSet<{contentId: string}>("contentId");
    const location = useLocation();
    const navigate = useNavigate();
    const {persona} = useAppState();
    const dispatch = useAppDispatch();
    const {data: personas} = useConfiguration<Array<IPersona>>("/personas");

    // The Path updates from outside
    useEffect(() => {
        if (menus.length> 0 && lastNavigation !== location.pathname) {
            lastNavigation = location.pathname;
            const path: Array<string> = location.pathname.replace(/^\//g, '').split("/");
            const menuOfPath = getMenusFromPath(menus, path);

            // Check if persona is changed via first path element
            if (menuOfPath && menuOfPath.length > 0) {
                const personaMenu = menuOfPath[0];

                if ((!persona || getHid(persona?.primaryMenu) !== getHid(personaMenu)) && personas) {
                    const personaToSet = personas.find(p => getHid(p.primaryMenu) === getHid(personaMenu));
                    if (personaToSet) {
                        dispatch({type: "APP_SET_PERSONA", persona: personaToSet});
                    }
                }
            }

            // Set Action of last element (only if menu has a valid action)
            if (menuOfPath && menuOfPath.length > 0) {
                const lastMenu = menuOfPath[menuOfPath.length - 1];
                if (lastMenu.action?._hid) {
                    const actionToSet = lastMenu.action;
                    lastAction = actionToSet;
                    setAction(actionToSet);

                    // Check if contentId is given
                    if (getPathFromMenu(lastMenu, menus).length === path.length - 1 ) {
                        setContentId({contentId: path[path.length - 1]});
                    }
                }
            }
        }
    }, [menus, location, contentId, setAction, setContentId, persona, dispatch, personas]);

    // Action changed => update Path
    useEffect(() => {
        if (action && action._hid && action !== lastAction) {
            lastAction = action;
            const menuWithAction = menus.find(menu => menu.action._hid === action._hid);
            if (!menuWithAction) return;

            let itemPath = "/" + getPathFromMenu(menuWithAction, menus).join("/");
             if (contentId?.contentId) itemPath += `/${contentId.contentId}`;
            
             if (lastNavigation !== itemPath) {
                navigate(itemPath);
             }
             lastNavigation = itemPath + location.search;
        }
    }, [action, menus, contentId, navigate, location.search]);



    return null;
}