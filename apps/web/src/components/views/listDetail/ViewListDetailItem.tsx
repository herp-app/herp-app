import type { IValues } from "herp-types";
import { Box, Card, CardContent } from "@mui/material";
import SelectionControl from "../viewSelection/SelectionControl";
import { useViewSelection } from "../viewSelection/useViewSelection";
import { getHid } from "../../../utils/helper";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { isNewTabClick, preventMiddleScroll } from "../../../app/tabs/newTabClick";
import { isOwnEntryClick } from "../entryClick";

/**
 * @file One entry of a list + detail view's list: frames the record's display, opens it with a
 * click (or Enter), marks the one that is open, and toggles it instead while the view selects. A
 * Cmd/Ctrl-click or middle click opens the record in a new tab (as the pane's "Open in a tab").
 * A click on a control inside the entry or one that ends a text selection does not open it.
 */

type Props = {
    children: React.ReactNode;
    item: IValues;
    /** Whether this record is the one open beside the list. */
    open: boolean;
    onOpen: (hid: string) => void;
};

export default function ViewListDetailItem({ children, item, open, onOpen }: Props) {
    const selection = useViewSelection();
    const hid = getHid(item._hid);
    const selectable = selection.active;
    const isSelected = selection.isSelected(hid);
    const { goToContent } = useTabNavigate();

    const openInNewTab = (event: React.MouseEvent<HTMLElement>): boolean => {
        if (selectable || !isNewTabClick(event) || !isOwnEntryClick(event)) return false;
        event.stopPropagation();
        void goToContent(hid, { target: "newTab" });
        return true;
    };

    const handleClick = (event: React.MouseEvent<HTMLElement>) => {
        event.stopPropagation();
        // Clicks from a control in the entry, from a dialog it renders, or that end a text
        // selection (copying) are not the entry's.
        if (!isOwnEntryClick(event)) return;
        // Selection mode: a click toggles, a double-click selects and applies (picker).
        if (selection.onEntryClick(hid, event.detail)) return;
        if (event.detail <= 1 && openInNewTab(event)) return;
        if (event.detail <= 1) onOpen(hid);
    };

    return <Card
        variant="outlined"
        role="button"
        tabIndex={0}
        aria-current={open ? "true" : undefined}
        onClick={handleClick}
        onAuxClick={openInNewTab}
        onMouseDown={(event) => preventMiddleScroll(event, !selectable)}
        onKeyDown={(event) => {
            // Only the entry itself: Enter on its action menu must not open the record as well.
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" && !selectable) onOpen(hid);
        }}
        sx={{
            position: "relative",
            cursor: "pointer",
            borderColor: open || isSelected ? "primary.main" : undefined,
            bgcolor: open ? "action.selected" : undefined,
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
        <CardContent sx={{ pl: selectable ? 5 : undefined, py: 1, "&:last-child": { pb: 1 } }}>
            {children}
        </CardContent>
    </Card>;
}
