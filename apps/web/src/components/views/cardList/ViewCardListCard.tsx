import type { IValues } from "herp-types";
import { Box, Card, CardContent } from "@mui/material";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { getHid } from "../../../utils/helper";
import { isNewTabClick, preventMiddleScroll } from "../../../app/tabs/newTabClick";

/**
 * @file Card of the card-list view: frames one item's Display, with selection and activation
 * (double-click in the tab, Cmd/Ctrl-click or middle click in a new tab).
 */

type Props = {
    children: React.ReactNode;
    item: IValues;
    /** Double-click activation — runs the card's first item action (like a
     *  table row's double-click). Ignored while the view is in selection mode. */
    onActivate?: () => void;
    /** Cmd/Ctrl-click or middle click — opens the first item action in a new
     *  tab. Ignored while the view is in selection mode. */
    onActivateInNewTab?: () => void;
};

/**
 * Card wrapper for a single item. Unlike the kanban card there is no
 * drag-and-drop: it just frames the Display. In selection mode (a reference
 * picker, or the user's "Select multiple") the card carries a selection
 * control top-left and a single click toggles the entry; otherwise a
 * double-click triggers the first item action via `onActivate` (mirrors the
 * table row). Positioned relative so overlays can anchor to it.
 */
export default function ViewCardListCard(props: Props) {
    const { children, item, onActivate, onActivateInNewTab } = props;
    const selection = useViewSelection();
    const hid = getHid(item._hid);

    // Only selectable in selection mode. A plain display card list shouldn't
    // highlight on click.
    const selectable = selection.active;
    const isSelected = selection.isSelected(hid);
    const interactive = selectable || !!onActivate;

    const handleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        // Selection mode: a click toggles, a double-click selects and applies
        // (picker) — no activation.
        if (selection.onEntryClick(hid, e.detail)) {
            return;
        }
        // Cmd/Ctrl-click opens the first item action in a new tab.
        if (e.detail === 1 && onActivateInNewTab && isNewTabClick(e)) {
            onActivateInNewTab();
            return;
        }
        // Otherwise a double-click activates the first item action.
        if (e.detail === 2 && onActivate && !isNewTabClick(e)) {
            onActivate();
        }
    };

    const newTabActive = !selectable && !!onActivateInNewTab;
    const handleAuxClick = (e: React.MouseEvent) => {
        if (!newTabActive || !isNewTabClick(e)) return;
        e.stopPropagation();
        onActivateInNewTab?.();
    };

    return <Card
        onClick={interactive ? handleClick : undefined}
        onAuxClick={handleAuxClick}
        onMouseDown={(e) => preventMiddleScroll(e, newTabActive)}
        elevation={isSelected ? 8 : 1}
        sx={{
            position: "relative",
            height: "100%",
            cursor: interactive ? "pointer" : "default",
            outline: isSelected ? 2 : 0,
            outlineColor: "primary.main",
        }}
    >
        {selectable && <Box sx={{ position: "absolute", top: 4, left: 4, zIndex: 2 }}>
            <SelectionControl
                checked={isSelected}
                single={selection.single}
                disabled={!isSelected && selection.limitReached}
                onChange={() => selection.toggle(hid)}
            />
        </Box>}
        <CardContent sx={{ pl: selectable ? 5 : undefined }}>
            {children}
        </CardContent>
    </Card>;
}
