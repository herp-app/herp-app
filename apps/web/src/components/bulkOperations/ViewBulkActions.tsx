import type { BulkOperationAction } from "herp-types";
import { Button } from "herp-ui";
import { ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import DeleteIcon from "@mui/icons-material/Delete";
import EditNoteIcon from "@mui/icons-material/EditNote";
import { useState } from "react";
import { useT } from "../translation/Translation";
import { useViewSelection } from "../views/viewSelection/useViewSelection";
import BulkOperationModal from "./BulkOperationModal";

/**
 * One entry of the bulk dropdown. `system` entries are built in; `workflow`
 * entries are the reserved slot for workflows fired on a selection (a `bulk`
 * trigger source) — offered here once that trigger exists.
 */
export interface BulkAction {
    key: string;
    label: string;
    kind: "system" | "workflow";
    icon?: React.ReactNode;
    run: () => void;
}

/**
 * The "Bulk operations" dropdown of a user-started multi selection. Enabled
 * once the selection satisfies its minimum; the endpoint enforces the
 * `bulkOperations` permission.
 */
export default function ViewBulkActions() {
    const t = useT();
    const { selected, min } = useViewSelection();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    /** The system operation whose wizard is open. */
    const [modalAction, setModalAction] = useState<BulkOperationAction | undefined>(undefined);

    const actions: BulkAction[] = [
        {
            key: "setValues",
            label: t("Set values of selected entries…"),
            kind: "system",
            icon: <EditNoteIcon fontSize="small" />,
            run: () => setModalAction("update"),
        },
        {
            key: "deleteEntries",
            label: t("Delete selected entries…"),
            kind: "system",
            icon: <DeleteIcon fontSize="small" color="error" />,
            run: () => setModalAction("delete"),
        },
    ];

    const enabled = selected.length >= Math.max(1, min ?? 1);

    return <>
        <Button
            variant="contained"
            size="small"
            disabled={!enabled}
            endIcon={<ArrowDropDownIcon />}
            onClick={(e) => setAnchor(e.currentTarget)}
        >
            {t("Bulk operations")}
        </Button>
        <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            {actions.map(action => <MenuItem
                key={action.key}
                onClick={() => {
                    setAnchor(null);
                    action.run();
                }}
            >
                {action.icon && <ListItemIcon>{action.icon}</ListItemIcon>}
                <ListItemText>{action.label}</ListItemText>
            </MenuItem>)}
        </Menu>

        <BulkOperationModal open={!!modalAction} action={modalAction ?? "update"} onClose={() => setModalAction(undefined)} />
    </>;
}
