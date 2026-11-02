import { IconButton, Tooltip } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import Icon from "../../ui/Icon";
import { useT } from "../translation/Translation";
import { setShowEmptyFieldsAtom, showEmptyFieldsAtom } from "../../app/AppContext";

/**
 * @file Header toggle of a display page that hides empty fields (S7): shows or hides those fields
 * again. Bound to the one per-person `showEmptyFields` switch, so the choice holds for every display.
 */

export default function ShowEmptyFieldsToggle() {
    const t = useT();
    const showEmpty = useAtomValue(showEmptyFieldsAtom);
    const setShowEmpty = useSetAtom(setShowEmptyFieldsAtom);
    const toggle = useCallback(() => setShowEmpty(!showEmpty), [setShowEmpty, showEmpty]);
    const label = t(showEmpty ? "Hide empty fields" : "Show empty fields");
    return (
        <Tooltip title={label}>
            <IconButton aria-label={label} aria-pressed={showEmpty} onClick={toggle}>
                <Icon>{showEmpty ? "visibility_off" : "visibility"}</Icon>
            </IconButton>
        </Tooltip>
    );
}
