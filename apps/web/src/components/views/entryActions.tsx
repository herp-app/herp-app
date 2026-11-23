import type { IMenu, IValues } from "herp-types";
import { ContextMenu, Icon, ListItemIcon, ListItemText, MenuItem } from "herp-ui";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import MenuAction from "../menus/MenuAction";
import ActionDelete from "../menus/actions/DeleteAction";
import { useT } from "../translation/Translation";
import { useDataContextById } from "../../app/dataContext/DataContext";
import { keepsBrowserMenu } from "./entryClick";

/**
 * @file The actions of an entry (table row, kanban card, card list card, list + detail entry), shared
 * by its ⋮ menu (`ViewKanbanItemActions`) and its right-click (`EntryContextMenu`, handover 10.12):
 * one Menu item per action with its icon and label (a workflow item keeps the menu open, so its run
 * status stays in view), and the delete confirmation of this entry, shown beside the menu once its
 * delete action ran (the delete context is shared by the whole view).
 */

/** Whether this entry's delete action ran; true until its confirmation has shown and closed. */
export function useDeleteRequest(): { deleteRequested: boolean; requestDelete: () => void } {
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
    return { deleteRequested, requestDelete: () => setDeleteRequested(true) };
}

type EntryActionItemProps = {
    action: IMenu;
    item: IValues;
    /** Closes a controlled menu: on the item's click, and from the action's wrapper (a middle click only reaches that). */
    onClose?: () => void;
    /** Called when a delete action runs, so the owner shows its confirmation. */
    onDeleteRequested?: () => void;
};

/** One action of an entry as a Menu item. */
export function EntryActionItem(props: EntryActionItemProps): ReactElement {
    const t = useT();
    const { action, item, onClose, onDeleteRequested } = props;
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

type EntryContextMenuProps = {
    /** The entry's actions, the same as its ⋮ menu. */
    actions: Array<IMenu | undefined> | undefined;
    item: IValues;
    /** No menu (e.g. the view hides its actions); the browser's menu stays. */
    disabled?: boolean;
    /** The entry: one element that accepts a ref (a TableRow, a card, a ListItemButton …). */
    children: ReactElement;
};

/**
 * The entry's actions on a right-click (or a long press, or the context-menu key / Shift+F10),
 * the same items as its ⋮ menu. A right-click on a link or an input in the entry, or with text
 * selected in it, keeps the browser's menu (copy).
 */
export function EntryContextMenu({ actions, item, disabled = false, children }: EntryContextMenuProps): ReactElement {
    const t = useT();
    const { deleteRequested, requestDelete } = useDeleteRequest();
    const present = (actions ?? []).filter((action): action is IMenu => !!action);
    if (present.length === 0) return children;
    return <>
        <ContextMenu
            menuLabel={t("Actions")}
            disabled={disabled}
            keepBrowserMenu={keepsBrowserMenu}
            menu={present.map((action) => (
                <EntryActionItem key={action._hid} action={action} item={item} onDeleteRequested={requestDelete} />
            ))}
        >
            {children}
        </ContextMenu>
        {deleteRequested && <ActionDelete />}
    </>;
}
