import type { IValues, IViewCardList, IViewProps } from "herp-types";
import { Skeleton, Text } from "herp-ui";
import type { ReactNode } from "react";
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
import styles from "./ViewCardList.module.css";

/**
 * @file Grid of the card-list view: one card per item. It fills its parent and scrolls inside it
 * (`fill`, a tab's page), or stays in the flow and grows with its cards (embedded).
 */

/** Code-only slot overrides for card displays: a factory per `slotId` that
 *  renders a host component for a given record (e.g. a live status probe).
 *  Mirrors the table's `columnComponents` — see {@link ViewCardList}. */
export type CardSlotComponents = Record<string, (item: IValues) => ReactNode>;

type Props = {
    cardList: IViewCardList;
    slotComponents?: CardSlotComponents;
    /** Fill the positioned parent and scroll inside it. Without, the grid grows with its cards. */
    fill?: boolean;
} & IViewProps;

/**
 * The card grid itself: a flat `columnsCount`-wide CSS grid. Every item is
 * rendered through the bound `display` (same mechanism as ViewKanbanBoard),
 * with no column grouping. With `fill` it scrolls inside the positioned
 * parent supplied by ViewCardList.
 */
export default function ViewCardListGrid(props: Props) {
    const { cardList, disableActions, slotComponents, fill = false } = props;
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
        return <div className={styles.hint}>
            <Text variant="body2" color="muted">
                <T>Pick a card display to preview this view.</T>
            </Text>
        </div>;
    }

    return <div className={styles.scroll} data-layout={fill ? "fill" : "flow"}>
        <div className={styles.grid} style={{ gridTemplateColumns: `repeat(${columnsCount}, minmax(0, 1fr))` }}>
            {dataFetching && Array.from({ length: columnsCount * 2 }).map((_, i) => (
                <Skeleton key={i} variant="rounded" height={160} />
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
                    {cardList.itemActions && cardList.itemActions.length > 0 && !disableActions && <div className={styles.itemActions}>
                        <ViewKanbanItemActions
                            actions={cardList.itemActions}
                            item={item}
                        />
                    </div>}
                </ViewCardListCard>
                </div>
                </EntryContextMenu>
            ))}

            {!dataFetching && data && data.data.length === 0 && <div className={styles.empty}>
                <Text variant="body2" color="muted"><T>No entries</T></Text>
            </div>}
        </div>
    </div>;
}
