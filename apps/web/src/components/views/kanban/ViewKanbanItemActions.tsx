import type { IValues, IViewKanban } from "herp-types";
import { Icon, IconButton, Menu, Tooltip } from "herp-ui";
import ActionDelete from "../../menus/actions/DeleteAction";
import { useT } from "../../translation/Translation";
import { useState } from "react";
import { EntryActionItem, useDeleteRequest } from "../entryActions";

/**
 * @file The ⋮ menu of an entry's actions on herp-ui (kanban card, list + detail entry, table row,
 * the chosen kanban card's section in the sidebar rail, and a timeline entry with more than two
 * actions): an
 * icon button opening a Menu with one item per action (`EntryActionItem`, shared with the entry's
 * right-click menu in entryActions.tsx). Choosing an item closes
 * the menu (so it never stays open behind the delete confirmation), but a workflow item keeps it
 * open, so its run status stays in view; the delete confirmation of this
 * entry's menu is rendered beside the menu (the delete context is shared by the whole view). Clicks,
 * double-clicks and middle clicks inside never reach the card or row underneath (the menu's portal
 * still bubbles in React). An action that opens a page offers a new tab and a split at the end of its
 * row, unless `openInActions` is false.
 */

type Props = {
    actions: IViewKanban["itemActions"];
    item: IValues;
    /** "Open in new tab" and "open in split" behind an action that opens a page; default true. */
    openInActions?: boolean;
    /** Size of the ⋮ button; small in a header (the rail section of a chosen kanban card). */
    size?: "small" | "medium";
}

export default function ViewKanbanItemActions(props: Props) {
    const t = useT();
    const {actions, item, openInActions = true, size} = props;
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
    // Set when this menu's delete action ran; reset once its confirmation has
    // shown and closed (the record leaves the delete context again).
    const { deleteRequested, requestDelete } = useDeleteRequest();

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
                size={size}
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
                return <EntryActionItem
                    action={action}
                    item={item}
                    key={action._hid}
                    onClose={handleClose}
                    onDeleteRequested={requestDelete}
                    openInActions={openInActions}
                />;
            })}
        </Menu>
        {deleteRequested && <ActionDelete />}
    </span>;
}
