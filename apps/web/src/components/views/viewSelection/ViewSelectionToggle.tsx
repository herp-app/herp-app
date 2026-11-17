import { Button, Icon } from "herp-ui";
import { useSetAtom } from "jotai";
import { useT } from "../../translation/Translation";
import { startViewSelectionAtom, closeViewSelectionAtom } from "../ViewContext";
import { useViewSelection } from "./useViewSelection";

/**
 * @file The filter-bar toggle on herp-ui (text Button with icon, as on the board): "Select multiple" /
 * "Close selection".
 */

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
        return <Button startIcon={<Icon name="close" size="md" />} onClick={() => close()}>
            {t("Close selection")}
        </Button>;
    }

    return <Button startIcon={<Icon name="checklist" size="md" />} onClick={() => start()}>
        {t("Select multiple")}
    </Button>;
}
