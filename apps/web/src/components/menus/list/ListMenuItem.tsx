import type { FieldPath, IMenu } from 'herp-types';
import React, { useState } from 'react';
import { useMatch } from "react-router-dom";
import { Collapse, IconButton, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Tooltip, Box } from '@mui/material';
import Icon from '../../../ui/Icon';
import T, { useT } from "../../../components/translation/Translation";
import ListMenu from "./ListMenu";
import { useTheme } from '@mui/material/styles';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VerticalSplitIcon from '@mui/icons-material/VerticalSplit';
import { useAtomValue, useSetAtom } from 'jotai';
import { menuUiAtom } from '../../../app/AppContext';
import { tabAtom, useActiveTab } from '../../../app/tabs/TabContext';
import useMenuItem from '../useMenuItem';
import { prefetchConfiguration } from '../../../utils/useConfiguration';
import useTabNavigate from '../../../app/tabs/useTabNavigate';

type ItemsProps = {
    menus: Array<IMenu>;
    menuItem: IMenu;
    maxDepth?: number;
    path: FieldPath;
}
  

const MenuItemList = (props: ItemsProps) => {
    const t = useT();
    const { menus, path, menuItem, maxDepth } = props;
    const theme = useTheme();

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
    const [tooltipOpen, setTooltipOpen] = useState(false);
    const rawAction = menuItem.action;
    const isLinkMenu = !!rawAction.link;

    const match = useMatch("/" + itemPath.join("/"));

    const onClick = () => {
        go();
    }

    const toggleCollapse = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dispatchTab({ type: "TAB_SET_MENU_EXPANSION", menuHid: menuItem._hid, expanded: !collapseOpen });
    }

    const childrenExist: boolean = menus.filter(menu => menu.hiddenInLeftSidebar !== true).find(items => items.parent === menuItem._hid) && (maxDepth ? path.length < maxDepth : true) ? true : false;

    let ControlElement =  <Tooltip 
        open={tooltipOpen} 
        title={t(menuItem.label)} 
        placement="right" 
        arrow
        onClose={() => setTooltipOpen(false)} 
        onOpen={() => iconMode ? setTooltipOpen(true) : setTooltipOpen(false)}
    >
        <ListItemButton
            sx={{
            ...iconMode ? {
                paddingLeft: 0,
                paddingRight: 0,
            } : {
                paddingLeft: theme.spacing(path.length),
            }}}
            onClick={onClick}
            selected={match ? true : false}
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
        {menuItem.icon && <ListItemIcon
                sx={{
                    mr: !iconMode ? 3 : 'auto',
                    justifyContent: 'center',
                    minWidth: 0,
                    width: iconMode ? "100%" : "auto",
                    marginRight: 1,
                }}
            >
                <Icon>{menuItem.icon}</Icon>
            </ListItemIcon>}
            <ListItemText
                primary={t(menuItem.label)}
                sx={{ display: iconMode ? "none" : "auto" }}
            />
            {isLinkMenu && !iconMode && (
                <Box
                    className="tab-actions"
                    sx={{
                        display: "flex",
                        opacity: 0,
                        transition: "opacity 0.15s",
                        ml: "auto",
                        ".MuiListItemButton-root:hover &": { opacity: 1 },
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <IconButton
                        size="small"
                        sx={{ padding: "2px" }}
                        onClick={(e) => { e.stopPropagation(); openInNewTab(menuItem); }}
                        title="Open in new tab"
                    >
                        <OpenInNewIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                    <IconButton
                        size="small"
                        sx={{ padding: "2px" }}
                        onClick={(e) => { e.stopPropagation(); openInSplit(menuItem); }}
                        title="Open in split"
                    >
                        <VerticalSplitIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                </Box>
            )}
            {childrenExist && !iconMode && (collapseOpen ? <ExpandLess onClick={toggleCollapse} /> : <ExpandMore  onClick={toggleCollapse}  />)}
        </ListItemButton>
    </Tooltip>;

    if (path.length === 1) {
        ControlElement = <ListSubheader 
            component="div" 
            id="nested-list-subheader"
            sx={{
                opacity: iconMode ? 0 : 1,
                lineHeight: "30px",
                height: iconMode ? 8 : 30,
                display: "flex",
            }}
            onClick={toggleCollapse}
        >
            <T>{menuItem.label}</T>
        </ListSubheader>;
    }

    return <>
        {ControlElement}
        {childrenExist && <Collapse in={collapseOpen} timeout="auto" unmountOnExit sx={{mb: 2}}>
                <ListMenu menus={menus} hid={menuItem._hid} maxDepth={maxDepth} path={itemPath} />
      </Collapse>}
    </>

}

export default MenuItemList;