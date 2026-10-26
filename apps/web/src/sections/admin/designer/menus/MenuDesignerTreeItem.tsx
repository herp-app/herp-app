import type { IMenu } from 'herp-types';
import { IconButton, ListItemButton, ListItemIcon, ListItemText, Tooltip } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { useSortable } from '@dnd-kit/sortable';
import Icon from '../../../../ui/Icon';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';

/**
 * @file One entry of the menu designer tree.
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
    };

    return (
        <ListItemButton
            ref={setNodeRef}
            style={style}
            {...attributes}
            {...listeners}
            selected={isSelected}
            onClick={(e) => {
                e.stopPropagation();
                dispatch({ type: "SELECT_MENU", id: hid });
            }}
            sx={{
                pl: 1 + depth * 2,
                borderRadius: 1,
                minHeight: 36,
            }}
        >
            {hasChildren && (
                <IconButton
                    size="small"
                    sx={{ p: 0, mr: 0.5, flexShrink: 0 }}
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleExpand?.();
                    }}
                >
                    {isExpanded ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                </IconButton>
            )}
            {menu.icon && (
                <ListItemIcon sx={{ minWidth: 32 }}>
                    <Icon>{menu.icon}</Icon>
                </ListItemIcon>
            )}
            <ListItemText
                primary={menu.label}
                primaryTypographyProps={{ variant: 'body2', noWrap: true }}
            />
            {errors?.length > 0 && (
                <Tooltip title={<T>Not completely configured yet</T>}>
                    <ErrorOutlineIcon fontSize="small" color="error" />
                </Tooltip>
            )}
        </ListItemButton>
    );
}
