import type { IValues } from "herp-types";
import { Card, CardContent } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewConfigAtom, selectViewItemAtom } from "../ViewContext";

type Props = {
    children: React.ReactNode;
    item: IValues;
    /** Double-click activation — runs the card's first item action (like a
     *  table row's double-click). Ignored while the view is in selection mode. */
    onActivate?: () => void;
};

/**
 * Card wrapper for a single item. Unlike the kanban card there is no
 * drag-and-drop: it just frames the Display. In selection mode
 * (`selection.maxSelect` set — e.g. a reference picker) a single click
 * toggles selection; otherwise a double-click triggers the first item
 * action via `onActivate` (mirrors the table row). Positioned relative so
 * item-action overlays can anchor to it.
 */
export default function ViewCardListCard(props: Props) {
    const { children, item, onActivate } = props;
    const selectItem = useSetAtom(selectViewItemAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const configuration = useAtomValue(viewConfigAtom);

    // Only selectable when the host view enables selection. A plain display
    // card list shouldn't highlight on click.
    const selectable = !!configuration.selection?.maxSelect;
    const isSelected = selected.includes(item._hid.toString());
    const interactive = selectable || !!onActivate;

    const handleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        // Selection mode: single click toggles selection (no activation).
        if (selectable) {
            selectItem(item._hid.toString());
            return;
        }
        // Otherwise a double-click activates the first item action.
        if (e.detail === 2 && onActivate) {
            onActivate();
        }
    };

    return <Card
        onClick={interactive ? handleClick : undefined}
        elevation={isSelected ? 8 : 1}
        sx={{
            position: "relative",
            height: "100%",
            cursor: interactive ? "pointer" : "default",
            outline: isSelected ? 2 : 0,
            outlineColor: "primary.main",
        }}
    >
        <CardContent>
            {children}
        </CardContent>
    </Card>;
}
