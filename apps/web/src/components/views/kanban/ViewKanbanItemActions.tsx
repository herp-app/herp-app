import { IconButton, ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import { IValues } from "../../../app/IApp";
import Icon from "../../../ui/Icon";
import IMenu from "../../menus/IMenu";
import MenuAction from "../../menus/MenuAction";
import T from "../../translation/Translation";
import { IViewKanban } from "../IView";
import { useState } from "react";
import { MoreVert } from "@mui/icons-material";

type Props = {
    actions: IViewKanban["itemActions"];
    item: IValues;
}

export default function ViewKanbanItemActions(props: Props) {
    const {actions, item} = props;
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
    const open = Boolean(anchorEl);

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
                />
        })}
    </Menu>
  </>


}

type RowActionButtonProps = {
    action: IMenu;
    item: IValues;
    onClick?: (event: React.MouseEvent<HTMLElement>) => void;
}
const RowActionButton = (props: RowActionButtonProps) => {
    const {action, item, onClick} = props;
    
    return <MenuAction
            menu={action}
            item={item}
        >
            <MenuItem key={action._hid} onClick={onClick}>
                <ListItemIcon>
                    {action.icon && <Icon>{action.icon}</Icon>}
                </ListItemIcon>
                <ListItemText>
                    <T>{action.label}</T>
                </ListItemText>
            </MenuItem>
        </MenuAction> 
    }