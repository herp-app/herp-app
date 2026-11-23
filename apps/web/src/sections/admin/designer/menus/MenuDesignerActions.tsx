import type { IMenu } from 'herp-types';
import { IconButton } from "herp-ui";
import { Box, List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Icon from '../../../../ui/Icon';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import btn from "../../../../ui/buttons/buttonLayout.module.css";

/**
 * @file Menu designer list of the actions of the selected menu.
 */

export default function MenuDesignerActions() {
    const { menus, selectedMenuId } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();

    // If the selected menu is itself an action, show sibling actions (same parent)
    const selectedMenu = selectedMenuId ? menus.find(m => m._hid === selectedMenuId) : undefined;
    const actionsParentId = selectedMenu?.hiddenInLeftSidebar ? selectedMenu.parent : selectedMenuId;

    const actions = actionsParentId
        ? menus
            .filter(m => m.parent === actionsParentId && m.hiddenInLeftSidebar)
            .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
        : [];

    return (
        <Box sx={{ minWidth: 180, borderLeft: 1, borderColor: 'divider', height: '100%', overflow: 'auto' }}>
            <Typography variant="subtitle2" sx={{ px: 2, py: 1, color: 'text.secondary' }}>
                <T>Actions</T>
            </Typography>
            {!selectedMenuId && (
                <Typography variant="body2" sx={{ px: 2, color: 'text.disabled' }}>
                    <T>Select a menu item.</T>
                </Typography>
            )}
            {selectedMenuId && actions.length === 0 && (
                <Typography variant="body2" sx={{ px: 2, color: 'text.disabled' }}>
                    <T>No actions.</T>
                </Typography>
            )}
            <List dense disablePadding>
                {actions.map(action => (
                    <ActionItem key={action._hid} action={action} />
                ))}
            </List>
        </Box>
    );
}

function ActionItem({ action }: { action: IMenu }) {
    const { selectedMenuId } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const hid = getHid(action._hid);

    return (
        <ListItemButton
            selected={selectedMenuId === action._hid}
            onClick={() => dispatch({ type: "SELECT_MENU", id: hid })}
            sx={{ borderRadius: 1, minHeight: 36 }}
        >
            <ListItemIcon sx={{ minWidth: 32 }}>
                {action.icon && <Icon>{action.icon}</Icon>}
            </ListItemIcon>
            <ListItemText
                primary={action.label}
                primaryTypographyProps={{ variant: 'body2', noWrap: true }}
            />
            <IconButton
                size="small"
                onClick={(e) => {
                    e.stopPropagation();
                    dispatch({ type: "MENU_DELETE", id: hid });
                }}
                className={btn.subtle}
            >
                <DeleteOutlineIcon fontSize="small" />
            </IconButton>
        </ListItemButton>
    );
}
