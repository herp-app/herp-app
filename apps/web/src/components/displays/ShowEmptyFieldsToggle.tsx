import { IconButton, Tooltip } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import Icon from "../../ui/Icon";
import { useT } from "../translation/Translation";
import { setShowEmptyFieldsAtom, showEmptyFieldsAtom } from "../../app/AppContext";

/**
 * @file Header toggle of a display page that hides empty fields (S7): shows or hides those fields
 * again. Bound to the one per-person `showEmptyFields` switch, so the choice holds for every display.
 * A toggle button: one name, its state only in `aria-pressed`; the tooltip and the icon say what a
 * click does. Still MUI: it sits beside the MUI header actions (`HeaderActions`) and moves to
 * herp-ui together with them.
 */

export default function ShowEmptyFieldsToggle() {
    const t = useT();
    const showEmpty = useAtomValue(showEmptyFieldsAtom);
    const setShowEmpty = useSetAtom(setShowEmptyFieldsAtom);
    const toggle = useCallback(() => setShowEmpty(!showEmpty), [setShowEmpty, showEmpty]);
    return (
        <Tooltip title={t(showEmpty ? "Hide empty fields" : "Show empty fields")}>
            <IconButton aria-label={t("Show empty fields")} aria-pressed={showEmpty} onClick={toggle}>
                <Icon>{showEmpty ? "visibility_off" : "visibility"}</Icon>
            </IconButton>
        </Tooltip>
    );
}
