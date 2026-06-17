import type { FieldPath, IMenu } from 'herp-types';
import { List, ListItem, ListItemIcon} from '@mui/material';
import Skeleton from '@mui/material/Skeleton';
import ListMenuItem from './ListMenuItem';
import { useAtomValue } from "jotai";
import { menuUiAtom } from "../../../app/AppContext";

type ListMenuProps = {
    menus: Array<IMenu>;
    hid: string;
    maxDepth?: number;
    path?: FieldPath;
}

const ListMenu = (props: ListMenuProps) => {
    const {menus, hid, maxDepth} = props;
    const path = props.path ? props.path : [];
    const { menuMode } = useAtomValue(menuUiAtom);

    const isFirstLevel = menus.length === 0 && path.length === 0;
    const parentMenu = menus.find(item => hid === item._hid);
    const isMaxDepthReached = maxDepth !== undefined && path.length >= maxDepth;

    // Generate a loading skeleton list only on first hierarchical level
    if(isFirstLevel && !isMaxDepthReached){
        return (
            <List component="nav" aria-label="main" data-testid="list menu loading skeleton">
                {[1,2,3,4,5,6].map(key => <ListItem key={key}>
                <ListItemIcon>
                    <Skeleton variant="circular" width={32} height={32} />
                </ListItemIcon>
                    {menuMode !== "icon" && <Skeleton variant="text" width={"100%"} height={24} />}
                </ListItem>)}
            </List>
        );
    }
    if(isMaxDepthReached || !parentMenu){
        return null;
    }

    // Filter menu items for this id and render them — sorted by `weight`
    // ascending, matching the Menu Designer (menuTreeUtils.getMenuTree). The
    // /menus array arrives in backend/insertion order, so without this sort the
    // sidebar order diverges from the designer's reordering.
    const menuItems = menus
        .filter(menuItem => menuItem.parent === hid)
        .filter(menu => menu.hiddenInLeftSidebar !== true)
        .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));

    const displayedPath = path.length === 0 ? [parentMenu.name] : path;

    return <List data-testid="list menu items">
        {menuItems.map(item => <ListMenuItem key={item._hid} menuItem={item} menus={menus} path={displayedPath} maxDepth={maxDepth} />)}
    </List>;
}

export default ListMenu;