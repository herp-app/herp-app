import type { IMenu } from "herp-types";
import { useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";
import { useAtomValue } from "jotai";
import { willNavigateHooksAtom } from "./MenuContext";

export default function useMenuNavigate() {
    const [, setAction] = useDataContextSet("action");
    const clearContentId = useDataContextClear("contentId");
    const clearContextFilterValues = useDataContextClear("filterValues");
    const willNavigateHooks = useAtomValue(willNavigateHooksAtom);


    const goToMenu = (menu: IMenu) => {
            let currentHookIndex = -1;

            const next = () => {
                currentHookIndex++;
                if (currentHookIndex < willNavigateHooks.length && willNavigateHooks[currentHookIndex]) {
                    willNavigateHooks[currentHookIndex](next);
                }

                if (willNavigateHooks.length === currentHookIndex) {
                    if (menu.action.link) {
                        clearContentId();
                        clearContextFilterValues();
                    }

                    setAction(menu.action);
                }
            }

           next();
    }

    return {
        go: goToMenu,
    }
}