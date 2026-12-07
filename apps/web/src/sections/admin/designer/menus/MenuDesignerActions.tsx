import type { IMenu } from 'herp-types';
import { Icon, IconButton, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Text } from "herp-ui";
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import btn from "../../../../ui/buttons/buttonLayout.module.css";
import styles from './MenuDesignerLists.module.css';

/**
 * @file Menu designer list of the actions of the selected menu, on the kit List (handover 10.10).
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
        <div className={`${styles.column} ${styles.columnEnd}`}>
            <Text className={styles.columnTitle} variant="subtitle2" color="muted">
                <T>Actions</T>
            </Text>
            {!selectedMenuId && (
                <Text className={styles.columnNote} variant="body2" color="disabled">
                    <T>Select a menu item.</T>
                </Text>
            )}
            {selectedMenuId && actions.length === 0 && (
                <Text className={styles.columnNote} variant="body2" color="disabled">
                    <T>No actions.</T>
                </Text>
            )}
            <List dense disablePadding>
                {actions.map(action => (
                    <ActionItem key={action._hid} action={action} />
                ))}
            </List>
        </div>
    );
}

function ActionItem({ action }: { action: IMenu }) {
    const { selectedMenuId } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const hid = getHid(action._hid);

    return (
        <ListItem>
            <ListItemButton
                element="div"
                selected={selectedMenuId === action._hid}
                onClick={() => dispatch({ type: "SELECT_MENU", id: hid })}
            >
                <ListItemIcon className={styles.itemIcon}>
                    {action.icon && <Icon name={action.icon} size="md" />}
                </ListItemIcon>
                <ListItemText primary={action.label} className={styles.itemLabel} />
                <IconButton
                    size="small"
                    aria-label="Delete"
                    onClick={(e) => {
                        e.stopPropagation();
                        dispatch({ type: "MENU_DELETE", id: hid });
                    }}
                    className={btn.subtle}
                >
                    <Icon name="delete_outline" size="md" />
                </IconButton>
            </ListItemButton>
        </ListItem>
    );
}
