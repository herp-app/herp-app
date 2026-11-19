import type { IMenu, IValues, IViewKanban } from "herp-types";
import { Icon, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from "herp-ui";
import MenuAction from "../../menus/MenuAction";
import ActionDelete from "../../menus/actions/DeleteAction";
import { useT } from "../../translation/Translation";
import { useEffect, useRef, useState } from "react";
import { useDataContextById } from "../../../app/dataContext/DataContext";

/**
 * @file The ⋮ menu of an entry's actions on herp-ui (kanban card, list + detail entry, table row): an
 * icon button opening a Menu with one item per action (its icon and label). Choosing an item closes
 * the menu (so it never stays open behind the delete confirmation), but a workflow item keeps it
 * open, so its run status stays in view (as in the timeline's menu); the delete confirmation of this
 * entry's menu is rendered beside the menu (the delete context is shared by the whole view). Clicks,
 * double-clicks and middle clicks inside never reach the card or row underneath (the menu's portal
 * still bubbles in React).
 */

type Props = {
    actions: IViewKanban["itemActions"];
    item: IValues;
}

export default function ViewKanbanItemActions(props: Props) {
    const t = useT();
    const {actions, item} = props;
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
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

    if (!actions) {
        return null;
    }

    const handleClose = () => setAnchorEl(null);

    return <span
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onAuxClick={(event) => event.stopPropagation()}
    >
        <Tooltip title={t("Actions")}>
            <IconButton
                aria-label={t("Actions")}
                aria-haspopup="menu"
                aria-expanded={anchorEl !== null}
                onClick={(event) => setAnchorEl(event.currentTarget)}
            >
                <Icon name="more_vert" size="md" />
            </IconButton>
        </Tooltip>
        <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={handleClose} placement="bottom-end" aria-label={t("Actions")}>
            {actions.map(action => {
                if (!action) {
                    return undefined;
                }
                return <RowActionItem
                    action={action}
                    item={item}
                    key={action._hid}
                    onClose={handleClose}
                    onDeleteRequested={() => setDeleteRequested(true)}
                />;
            })}
        </Menu>
        {deleteRequested && <ActionDelete />}
    </span>;
}

type RowActionItemProps = {
    action: IMenu;
    item: IValues;
    /** Closes the menu: on the item's click, and from the action's wrapper (a middle click only reaches that). */
    onClose?: () => void;
    /** Called when a delete action runs, so the owner shows its confirmation. */
    onDeleteRequested?: () => void;
}

const RowActionItem = (props: RowActionItemProps) => {
    const t = useT();
    const {action, item, onClose, onDeleteRequested} = props;
    // A workflow item keeps the menu open: its run status and its tooltip (running, failed, why it
    // is locked) are only shown in the item.
    const keepOpen = Boolean(action.action?.workflow);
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
            <MenuItem keepOpen={keepOpen} onClick={keepOpen ? undefined : onClose}>
                <ListItemIcon>{action.icon ? <Icon name={action.icon} size="md" /> : null}</ListItemIcon>
                <ListItemText>{t(action.label)}</ListItemText>
            </MenuItem>
        </MenuAction>;
}
