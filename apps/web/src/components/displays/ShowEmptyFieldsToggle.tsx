import { Button, Icon } from "herp-ui";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import { useT } from "../translation/Translation";
import { setShowEmptyFieldsAtom, showEmptyFieldsAtom } from "../../app/AppContext";

/**
 * @file Header toggle of a display page that hides empty fields (S7): shows or hides those fields
 * again. Bound to the one per-person `showEmptyFields` switch, so the choice holds for every display.
 * A text toggle button with its icon, like every action (designer, 2026-11-19; board "Show empty
 * fields"): one fixed name, the state in `aria-pressed` and in the icon (eye open while the empty
 * fields are hidden, crossed out while they show).
 */

export default function ShowEmptyFieldsToggle() {
    const t = useT();
    const showEmpty = useAtomValue(showEmptyFieldsAtom);
    const setShowEmpty = useSetAtom(setShowEmptyFieldsAtom);
    const toggle = useCallback(() => setShowEmpty(!showEmpty), [setShowEmpty, showEmpty]);
    return (
        <Button
            startIcon={<Icon name={showEmpty ? "visibility_off" : "visibility"} size="md" />}
            aria-pressed={showEmpty}
            onClick={toggle}
        >
            {t("Show empty fields")}
        </Button>
    );
}
