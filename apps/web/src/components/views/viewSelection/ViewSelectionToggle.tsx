import { Button } from "@mui/material";
import ChecklistIcon from "@mui/icons-material/Checklist";
import CloseIcon from "@mui/icons-material/Close";
import { useSetAtom } from "jotai";
import { useT } from "../../translation/Translation";
import { startViewSelectionAtom, closeViewSelectionAtom } from "../ViewContext";
import { useViewSelection } from "./useViewSelection";

/**
 * The filter-bar toggle between the normal mode and a user-started multi
 * selection. "Select multiple" enters selection mode (cards/rows get their
 * controls, the status bar appears, kanban stops opening its sidebar);
 * "Close selection" resets the selection and returns. Hidden when a host
 * injected the selection (a picker cannot leave it).
 */
export default function ViewSelectionToggle() {
    const t = useT();
    const { active, host } = useViewSelection();
    const start = useSetAtom(startViewSelectionAtom);
    const close = useSetAtom(closeViewSelectionAtom);

    if (host) {
        return null;
    }

    if (active) {
        return <Button variant="outlined" startIcon={<CloseIcon />} onClick={() => close()}>
            {t("Close selection")}
        </Button>;
    }

    return <Button variant="outlined" startIcon={<ChecklistIcon />} onClick={() => start()}>
        {t("Select multiple")}
    </Button>;
}
