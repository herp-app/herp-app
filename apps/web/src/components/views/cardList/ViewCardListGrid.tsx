import type { IValues, IViewCardList, IViewProps } from "herp-types";
import { Text } from "herp-ui";
import type { ReactNode } from "react";
import { Box, Skeleton } from "@mui/material";
import { useAtomValue } from "jotai";
import Display from "../../displays/Display";
import T from "../../translation/Translation";
import { viewDataAtom, viewConfigAtom, viewDataFetchingAtom } from "../ViewContext";
import ViewKanbanItemActions from "../kanban/ViewKanbanItemActions";
import { EntryContextMenu } from "../entryActions";
import entryStyles from "../entryActions.module.css";
import ViewCardListCard from "./ViewCardListCard";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { canOpenInNewTab } from "../../../app/tabs/newTabClick";
import { getHid } from "../../../utils/helper";

/**
 * @file Grid of the card-list view: one card per item.
 */

/** Code-only slot overrides for card displays: a factory per `slotId` that
 *  renders a host component for a given record (e.g. a live status probe).
 *  Mirrors the table's `columnComponents` — see {@link ViewCardList}. */
export type CardSlotComponents = Record<string, (item: IValues) => ReactNode>;

type Props = {
    cardList: IViewCardList;
    slotComponents?: CardSlotComponents;
} & IViewProps;

/**
 * The card grid itself: a flat `columnsCount`-wide CSS grid. Every item is
 * rendered through the bound `display` (same mechanism as ViewKanbanBoard),
 * with no column grouping. Scrolls inside the positioned parent supplied by
 * ViewCardList.
 */
export default function ViewCardListGrid(props: Props) {
    const { cardList, disableActions, slotComponents } = props;
    const data = useAtomValue(viewDataAtom);
    const configuration = useAtomValue(viewConfigAtom);
    const dataFetching = useAtomValue(viewDataFetchingAtom);
    const { go, openInNewTab } = useTabNavigate();

    const columnsCount = Math.max(1, cardList.columnsCount || 4);

    // Double-clicking a card runs its first item action (like a table row);
    // a Cmd/Ctrl-click or middle click runs it in a new tab.
    const firstAction = !disableActions ? cardList.itemActions?.[0] : undefined;

    // In the designer a cardList can exist before a Display is picked. Guard
    // the render so the live preview shows a hint instead of crashing on
    // `display.layouts`.
    if (!cardList.display) {
        return <Box sx={{ p: 4, textAlign: "center" }}>
            <Text variant="body2" color="muted">
                <T>Pick a card display to preview this view.</T>
            </Text>
        </Box>;
    }

    return <Box sx={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        overflow: "auto",
        p: 2,
    }}>
        <Box sx={{
            display: "grid",
            gridTemplateColumns: `repeat(${columnsCount}, minmax(0, 1fr))`,
            gap: 2,
            alignItems: "start",
        }}>
            {dataFetching && Array.from({ length: columnsCount * 2 }).map((_, i) => (
                <Skeleton key={i} variant="rectangular" height={160} sx={{ borderRadius: 1 }} />
            ))}

            {!dataFetching && data && data.data.map((item: IValues) => (
                <EntryContextMenu key={getHid(item._hid)} actions={cardList.itemActions} item={item} disabled={disableActions}>
                <div className={entryStyles.contents}>
                <ViewCardListCard
                    item={item}
                    onActivate={firstAction ? () => go(firstAction, { _hid: getHid(item._hid) }) : undefined}
                    onActivateInNewTab={firstAction && canOpenInNewTab(firstAction) ? () => openInNewTab(firstAction, { item: { _hid: getHid(item._hid) } }) : undefined}
                >
                    <Display
                        schema={configuration.entity.fields}
                        values={item}
                        layouts={cardList.display.layouts}
                        defaultLabelPlacement={cardList.display?.defaultLabelPlacement}
                        slotOverrides={slotComponents
                            ? Object.fromEntries(Object.entries(slotComponents).map(([id, fn]) => [id, fn(item)]))
                            : undefined}
                    />
                    {cardList.itemActions && cardList.itemActions.length > 0 && !disableActions && <Box
                        sx={{
                            position: "absolute",
                            right: 1,
                            top: 1,
                        }}
                    >
                        <ViewKanbanItemActions
                            actions={cardList.itemActions}
                            item={item}
                        />
                    </Box>}
                </ViewCardListCard>
                </div>
                </EntryContextMenu>
            ))}

            {!dataFetching && data && data.data.length === 0 && <Box sx={{ gridColumn: "1 / -1", p: 4, textAlign: "center" }}>
                <Text variant="body2" color="muted"><T>No entries</T></Text>
            </Box>}
        </Box>
    </Box>;
}
