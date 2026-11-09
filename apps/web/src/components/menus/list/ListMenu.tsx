import type { FieldPath, IMenu } from 'herp-types';
import { List, ListItem, ListItemIcon, Skeleton } from 'herp-ui';
import ListMenuItem from './ListMenuItem';
import { useAtomValue } from "jotai";
import { menuUiAtom } from "../../../app/AppContext";
import styles from './ListMenu.module.css';

/**
 * @file The left menu's list of one level, on herp-ui List: the entries under a menu, sorted by
 * `weight` like the Menu Designer, each a ListMenuItem; while the menus load, a skeleton list on the
 * first level (round icon placeholders, and text lines unless the menu is in icon mode).
 */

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
            <List aria-label="main" data-testid="list menu loading skeleton">
                {[1,2,3,4,5,6].map(key => <ListItem key={key}>
                    <ListItemIcon>
                        <Skeleton variant="circular" width={24} height={24} />
                    </ListItemIcon>
                    {menuMode !== "icon" && <Skeleton variant="text" className={styles.skeletonText} />}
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

    return <List data-testid="list menu items" disablePadding={path.length > 0}>
        {menuItems.map(item => <ListMenuItem key={item._hid} menuItem={item} menus={menus} path={displayedPath} maxDepth={maxDepth} />)}
    </List>;
}

export default ListMenu;
