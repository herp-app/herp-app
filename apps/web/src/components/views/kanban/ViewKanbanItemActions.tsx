import type { IMenu, IValues, IViewKanban } from "herp-types";
import { IconButton, ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import Icon from "../../../ui/Icon";
import MenuAction from "../../menus/MenuAction";
import ActionDelete from "../../menus/actions/DeleteAction";
import T from "../../translation/Translation";
import { useEffect, useRef, useState } from "react";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import { MoreVert } from "@mui/icons-material";

/**
 * @file The ⋮ menu of a kanban card or list + detail entry with the view's item actions. A click on an
 * entry closes the menu; the delete confirmation of this card's menu is rendered beside the menu, so it
 * stays open after (only this card's, the delete context is shared by the whole view).
 */

type Props = {
    actions: IViewKanban["itemActions"];
    item: IValues;
}

export default function ViewKanbanItemActions(props: Props) {
    const {actions, item} = props;
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
    const open = Boolean(anchorEl);
    // Set when this menu's delete action ran; reset once its confirmation has
    // shown and closed (the record leaves the delete context again).
    const [deleteRequested, setDeleteRequested] = useState(false);
    const deleteData = useDataContextById("delete");
    const confirmationShown = useRef(false);
    useEffect(() => {
        if (!deleteRequested) return;
        if (deleteData) {
            confirmationShown.current = true;
        } else if (confirmationShown.current) {
            confirmationShown.current = false;
            setDeleteRequested(false);
        }
    }, [deleteRequested, deleteData]);

    const handleClick = (event: React.MouseEvent<HTMLElement>) => {
        event.stopPropagation();
        setAnchorEl(event.currentTarget);
    };
    const handleClose = () => {
        setAnchorEl(null);
    };

    if (!actions) {
        return null;
    }

    return <>
    
        <IconButton
        aria-label="more"
        id="long-button"
        aria-controls={open ? 'long-menu' : undefined}
        aria-expanded={open ? 'true' : undefined}
        aria-haspopup="true"
        onClick={handleClick}
    >
        <MoreVert />
    </IconButton>
    <Menu
        id="long-menu"
        MenuListProps={{
            'aria-labelledby': 'long-button',
        }}
        onClick={(e) => e.stopPropagation()}
        anchorEl={anchorEl}
        open={open}
        onClose={(e: React.MouseEvent<HTMLElement>) => {handleClose()}}
    >
         {actions.map(action => {
            if (!action) {
                return undefined;
            }

            return <RowActionButton
                    action={action}
                    item={item}
                    key={action._hid}
                    onClose={handleClose}
                    onDeleteRequested={() => setDeleteRequested(true)}
                />
        })}
    </Menu>
    {deleteRequested && <ActionDelete />}
  </>


}

type RowActionButtonProps = {
    action: IMenu;
    item: IValues;
    /** Closes the menu: on the entry's click, and from the action's wrapper (a middle click only reaches that). */
    onClose?: () => void;
    /** Called when a delete action runs, so the owner shows its confirmation. */
    onDeleteRequested?: () => void;
}
const RowActionButton = (props: RowActionButtonProps) => {
    const {action, item, onClose, onDeleteRequested} = props;
    const beforeOnClick = () => {
        if (action.action?.delete) onDeleteRequested?.();
        onClose?.();
    };
    
    return <MenuAction
            menu={action}
            item={item}
            withDeleteDialog={false}
            beforeOnClick={beforeOnClick}
        >
            <MenuItem key={action._hid} onClick={onClose}>
                <ListItemIcon>
                    {action.icon && <Icon>{action.icon}</Icon>}
                </ListItemIcon>
                <ListItemText>
                    <T>{action.label}</T>
                </ListItemText>
            </MenuItem>
        </MenuAction> 
    }