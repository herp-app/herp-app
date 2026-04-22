import type { IMenu } from "herp-types";
import { useMatch} from "react-router-dom";
import { useAtomValue } from "jotai";
import { menusAtom } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";
import useTabNavigate from "../../app/tabs/useTabNavigate";


export default function useMenuItem(menu: IMenu) {
    const menus = useAtomValue(menusAtom);
    const itemPath = getPathFromMenu(menu, menus) ?? [];
    const {go} = useTabNavigate();

    const match = useMatch({
        path: "/" + itemPath.join("/")
      });
      
    const goToMenu = () => {
       go(menu);
    }

    return {
        active: match,
        go: goToMenu,
    }
}