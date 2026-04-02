import type { IMenu } from "herp-types";
import { useMatch} from "react-router-dom";
import { useMenuState } from "./MenuContext";
import { getPathFromMenu } from "./MenuUtils";
import useTabNavigate from "../../app/tabs/useTabNavigate";


export default function useMenuItem(menu: IMenu) {
    const menuState = useMenuState();
    const itemPath = getPathFromMenu(menu, menuState.menus);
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