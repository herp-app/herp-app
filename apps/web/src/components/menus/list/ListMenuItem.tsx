import type { FieldPath, IMenu } from 'herp-types';
import type { CSSProperties } from 'react';
import { matchPath, useLocation } from "react-router-dom";
import { Collapse, ContextMenu, Icon, IconButton, ListItem, ListItemButton, ListItemIcon, ListItemText, ListSubheader, MenuItem, Tooltip } from 'herp-ui';
import T, { useT } from "../../../components/translation/Translation";
import ListMenu from "./ListMenu";
import { useAtomValue, useSetAtom } from 'jotai';
import { menuUiAtom } from '../../../app/AppContext';
import { tabAtom, useActiveTab } from '../../../app/tabs/TabContext';
import useMenuItem from '../useMenuItem';
import { prefetchConfiguration } from '../../../utils/useConfiguration';
import useTabNavigate from '../../../app/tabs/useTabNavigate';
import styles from './ListMenu.module.css';
import { visibleChildrenOf } from '../MenuUtils';

/**
 * @file One entry of the left menu, on herp-ui List parts: a group heading (second level, a
 * ListSubheader that folds the group, kept in icon mode: centred, the full title on hover; left out
 * while the group has no entry to show) or a ListItemButton with icon and label, selected for the
 * current route and the routes below it (a record opened from its list), indented by its depth below the group. In icon mode only the icon shows, with the
 * label as a tooltip. A link entry offers "open in new tab" / "open in split" on hover or focus, overlaid on the
 * end of the entry so they take no room otherwise, and the same two on a right-click (kit ContextMenu,
 * also in icon mode); an entry with children folds them in a Collapse,
 * its open state kept per tab.
 */

type ItemsProps = {
    menus: Array<IMenu>;
    menuItem: IMenu;
    maxDepth?: number;
    path: FieldPath;
}

const MenuItemList = (props: ItemsProps) => {
    const t = useT();
    const { menus, path, menuItem, maxDepth } = props;

    const itemPath = [...path, menuItem.name];
    const { menuMode } = useAtomValue(menuUiAtom);
    // Left-sidebar menu expansion lives per-tab so a user can keep one
    // branch of the tree open in tab A and a different branch in tab B
    // without the global atom flipping under them on every switch.
    // Missing entry (never toggled) falls back to expanded — matches
    // the prior default-expanded behavior of the global atom.
    const activeTab = useActiveTab();
    const dispatchTab = useSetAtom(tabAtom);
    const expandedFromTab = activeTab?.expandedMenus?.[menuItem._hid];
    const collapseOpen = expandedFromTab ?? true;
    const {go} = useMenuItem(menuItem);
    const { openInNewTab, openInSplit } = useTabNavigate();
    const iconMode = menuMode === "icon";
    const rawAction = menuItem.action;
    const isLinkMenu = !!rawAction.link;
    const label = t(menuItem.label);

    const { pathname } = useLocation();

    const toggleCollapse = () => {
        dispatchTab({ type: "TAB_SET_MENU_EXPANSION", menuHid: menuItem._hid, expanded: !collapseOpen });
    }

    const visibleChildren = visibleChildrenOf(menus, menuItem._hid);
    const childrenExist: boolean = visibleChildren.length > 0 && (maxDepth ? path.length < maxDepth : true);

    // Selected for its own route and every route below it (a record opened from the list, e.g.
    // customers/show_customer/<id>), unless a shown child entry is the closer match.
    const ownPath = "/" + itemPath.join("/");
    const isWithin = (route: string) => !!matchPath({ path: route, end: false }, pathname);
    const shownChildren = childrenExist && collapseOpen ? visibleChildren : [];
    const selected = isWithin(ownPath) && !shownChildren.some(child => isWithin(ownPath + "/" + child.name));

    const children = childrenExist && <li className={styles.children}>
        <Collapse in={collapseOpen} unmountOnExit>
            <ListMenu menus={menus} hid={menuItem._hid} maxDepth={maxDepth} path={itemPath} />
        </Collapse>
    </li>;

    // Second level: the group heading, which folds its group. A group without an entry to show
    // (e.g. its entries belong to a feature that is switched off) is a dead heading: left out.
    if (path.length === 1) {
        if (visibleChildren.length === 0) return null;
        return <>
            <ListSubheader className={styles.subheader} data-icon-mode={iconMode ? "" : undefined}>
                <button type="button" className={styles.subheaderButton} onClick={toggleCollapse} aria-expanded={collapseOpen} title={iconMode ? label : undefined}>
                    <T>{menuItem.label}</T>
                </button>
            </ListSubheader>
            {children}
        </>;
    }

    // The open-in actions take no room until the row is hovered or focused: they overlay the end of the
    // pill, and only then does the label make way (CSS), so a narrow menu keeps the whole label.
    const hasHoverActions = !iconMode && isLinkMenu;
    const actions = !iconMode && (isLinkMenu || childrenExist) ? <span className={styles.actions}>
        {hasHoverActions && <span className={styles.hoverActions}>
            <Tooltip title={t("Open in new tab")}>
                <IconButton size="small" className={styles.actionButton} aria-label={t("Open in new tab")} onClick={() => openInNewTab(menuItem)}>
                    <Icon name="open_in_new" size="sm" />
                </IconButton>
            </Tooltip>
            <Tooltip title={t("Open in split")}>
                <IconButton size="small" className={styles.actionButton} aria-label={t("Open in split")} onClick={() => openInSplit(menuItem)}>
                    <Icon name="vertical_split" size="sm" />
                </IconButton>
            </Tooltip>
        </span>}
        {childrenExist && <IconButton size="small" className={styles.expandButton} aria-label={collapseOpen ? t("Collapse") : t("Expand")} aria-expanded={collapseOpen} onClick={toggleCollapse}>
            <Icon name={collapseOpen ? "expand_less" : "expand_more"} size="md" />
        </IconButton>}
    </span> : undefined;

    return <>
        <ListItem className={styles.row} secondaryAction={actions} data-hover-actions={hasHoverActions ? "" : undefined}>
            <Tooltip title={iconMode ? label : ""} placement="right">
                <ContextMenu
                    disabled={!isLinkMenu}
                    menuLabel={label}
                    menu={<>
                        <MenuItem onClick={() => openInNewTab(menuItem)}>
                            <ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon>
                            <ListItemText>{t("Open in new tab")}</ListItemText>
                        </MenuItem>
                        <MenuItem onClick={() => openInSplit(menuItem)}>
                            <ListItemIcon><Icon name="vertical_split" size="md" /></ListItemIcon>
                            <ListItemText>{t("Open in split")}</ListItemText>
                        </MenuItem>
                    </>}
                >
                <ListItemButton
                    className={styles.button}
                    data-icon-mode={iconMode ? "" : undefined}
                    style={{ '--menu-depth': path.length } as CSSProperties}
                    onClick={() => go()}
                    selected={selected}
                    aria-label={iconMode ? label : undefined}
                    data-testid="list menu item"
                    onMouseOver={() => {
                        if (rawAction.link) {
                            const link = rawAction.link;
                            if (link.type === "view") {
                                prefetchConfiguration('/views/' + link._hid);
                            }
                        }
                    }}
                >
                    {menuItem.icon && <ListItemIcon><Icon name={menuItem.icon} size="md" /></ListItemIcon>}
                    {!iconMode && <ListItemText>{label}</ListItemText>}
                </ListItemButton>
                </ContextMenu>
            </Tooltip>
        </ListItem>
        {children}
    </>;
}

export default MenuItemList;
