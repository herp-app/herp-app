import { CircularProgress } from '@mui/material';
import ComponentSelector from './ComponentSelector';
import { useAtomValue } from "jotai";
import { menusAtom } from "../components/menus/MenuContext";

/**
 * Per-tab content router. Each tab renders its content via ComponentSelector,
 * which decides what to show based on the tab's own DataContext action.
 *
 * URL-based routing is handled by RouteActionMapper which syncs URL <-> active tab's navStack.
 * Special pages (Admin, Logs, Profile) are now menu-driven via `action.custom` identifiers.
 */
const Routing = () => {
    const menus = useAtomValue(menusAtom);

    if (!menus) {
        return <CircularProgress size={60} />;
    }

    return <ComponentSelector />;
};

export default Routing;
