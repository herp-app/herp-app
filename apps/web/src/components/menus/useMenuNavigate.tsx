import type { IMenu } from "herp-types";
import { useNavigate } from "react-router-dom";
import { useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";
import { useMenuState } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";

export default function useMenuNavigate() {
    const [, setAction] = useDataContextSet("action");
    const clearContentId = useDataContextClear("contentId");
    const clearContextFilterValues = useDataContextClear("filterValues");
    const {willNavigateHooks, menus} = useMenuState();
    const navigate = useNavigate();


    const goToMenu = (menu: IMenu) => {
            let currentHookIndex = -1;

            const next = () => {
                currentHookIndex++;
                if (currentHookIndex < willNavigateHooks.length && willNavigateHooks[currentHookIndex]) {
                    willNavigateHooks[currentHookIndex](next);
                }

                if (willNavigateHooks.length === currentHookIndex) {
                    if (menu.action?._hid) {
                        if (menu.action.link) {
                            clearContentId();
                            clearContextFilterValues();
                        }
                        setAction(menu.action);
                    } else {
                        // Container menu — navigate directly by path
                        const path = getPathFromMenu(menu, menus);
                        if (path) {
                            navigate("/" + path.join("/"));
                        }
                    }
                }
            }

           next();
    }

    return {
        go: goToMenu,
    }
}