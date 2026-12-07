import type { IMenu } from 'herp-types';
import type { CSSProperties } from 'react';
import { Icon, IconButton, ListItem, ListItemButton, ListItemIcon, ListItemText, Tooltip } from "herp-ui";
import { useSortable } from '@dnd-kit/sortable';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import styles from './MenuDesignerLists.module.css';

/**
 * @file One entry of the menu designer tree: a kit list row indented by its depth, with the expand
 * toggle, the menu icon and label, and a mark when it is not completely configured (handover 10.10).
 */

type Props = {
    menu: IMenu;
    depth: number;
    hasChildren?: boolean;
    isExpanded?: boolean;
    onToggleExpand?: () => void;
};

export default function MenuDesignerTreeItem({ menu, depth, hasChildren, isExpanded, onToggleExpand }: Props) {
    const { menus, selectedMenuId, menuErrors } = useMenuDesignerState();
    const errors = menuErrors[getHid(menu._hid)];
    const dispatch = useMenuDesignerDispatch();
    const hid = getHid(menu._hid);

    // Also highlight when a child action (hiddenInLeftSidebar) is selected
    const selectedMenu = selectedMenuId ? menus.find(m => m._hid === selectedMenuId) : undefined;
    const isSelected = selectedMenuId === menu._hid
        || (selectedMenu?.hiddenInLeftSidebar && selectedMenu.parent === menu._hid);

    const {
        attributes,
        listeners,
        setNodeRef,
        isDragging,
    } = useSortable({
        id: hid,
        data: { menu, depth },
    });

    const style = {
        opacity: isDragging ? 0.3 : 1,
        '--tree-depth': depth,
    } as CSSProperties;

    return (
        <ListItem>
            <ListItemButton
                ref={setNodeRef}
                style={style}
                {...attributes}
                {...listeners}
                element="div"
                className={styles.treeRow}
                selected={!!isSelected}
                onClick={(e) => {
                    e.stopPropagation();
                    dispatch({ type: "SELECT_MENU", id: hid });
                }}
            >
                {hasChildren && (
                    <IconButton
                        size="small"
                        className={styles.toggle}
                        aria-expanded={!!isExpanded}
                        aria-label={menu.label}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleExpand?.();
                        }}
                    >
                        <Icon name={isExpanded ? 'expand_more' : 'chevron_right'} size="md" />
                    </IconButton>
                )}
                {menu.icon && (
                    <ListItemIcon className={styles.itemIcon}>
                        <Icon name={menu.icon} size="md" />
                    </ListItemIcon>
                )}
                <ListItemText primary={menu.label} className={styles.itemLabel} />
                {errors?.length > 0 && (
                    <Tooltip title={<T>Not completely configured yet</T>}>
                        <Icon name="error_outline" size="md" className={styles.error} />
                    </Tooltip>
                )}
            </ListItemButton>
        </ListItem>
    );
}
