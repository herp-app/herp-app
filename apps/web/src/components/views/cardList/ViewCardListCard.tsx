import type { IValues } from "herp-types";
import { Card, CardContent } from "@mui/material";
import { useAtomValue, useSetAtom } from "jotai";
import { viewSelectedAtom, viewConfigAtom, selectViewItemAtom } from "../ViewContext";

type Props = {
    children: React.ReactNode;
    item: IValues;
};

/**
 * Card wrapper for a single item. Unlike the kanban card there is no
 * drag-and-drop: it just frames the Display and forwards clicks to the
 * shared selection atom when the view opts into selection (`selection.maxSelect`
 * set — e.g. a reference picker). Positioned relative so item-action overlays
 * can anchor to it.
 */
export default function ViewCardListCard(props: Props) {
    const { children, item } = props;
    const selectItem = useSetAtom(selectViewItemAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const configuration = useAtomValue(viewConfigAtom);

    // Only selectable when the host view enables selection. A plain display
    // card list shouldn't highlight on click.
    const selectable = !!configuration.selection?.maxSelect;
    const isSelected = selected.includes(item._hid.toString());

    return <Card
        onClick={selectable ? (e) => {
            e.stopPropagation();
            selectItem(item._hid.toString());
        } : undefined}
        elevation={isSelected ? 8 : 1}
        sx={{
            position: "relative",
            height: "100%",
            cursor: selectable ? "pointer" : "default",
            outline: isSelected ? 2 : 0,
            outlineColor: "primary.main",
        }}
    >
        <CardContent>
            {children}
        </CardContent>
    </Card>;
}
