import type { IView, IViewCardList, IViewProps } from "herp-types";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewKanbanSort from "../kanban/ViewKanbanSort";
import ViewPagination from "../ViewPagination";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import ViewCardListGrid, { type CardSlotComponents } from "./ViewCardListGrid";
import { useIsTabPageView } from "../viewRecordBinding";
import { getHid } from "../../../utils/helper";
import styles from "./ViewCardList.module.css";

/**
 * @file The card-list view: the filter bar with sort and pagination above a grid of cards. As the
 * page of a tab it fills the page and its cards scroll inside it. Embedded in a dashboard or a
 * display it grows with its cards, because nothing gives it a height there.
 */

type Props = {
    view: IView;
    /** Code-only slot overrides injected into each card's Display (e.g. a
     *  live status probe the layout can't express). */
    slotComponents?: CardSlotComponents;
} & IViewProps;

/**
 * Card-list view — a flat, paginated CSS-grid of Display-rendered cards.
 * Reuses the shared view shell (filter bar + sort + pagination + total count)
 * exactly like kanban, but renders every item identically through the bound
 * `display` instead of grouping them into columns. `columnsCount` is a fixed
 * config value; there is no per-user runtime setting.
 */
export default function ViewCardList(props: Props) {
    const { view } = props;

    if (!view.viewType?.cardList) {
        return <>Error: This view is not a cardList</>;
    }

    return <ViewCardListView
        cardList={view.viewType.cardList}
        view={view}
        disableActions={props.disableActions}
        slotComponents={props.slotComponents}
    />;
}

function ViewCardListView(props: { cardList: IViewCardList; view: IView; disableActions?: boolean; slotComponents?: CardSlotComponents }) {
    const { cardList, view, disableActions, slotComponents } = props;
    const fill = useIsTabPageView(getHid(view._hid));

    // Block-level toggles. Absent reads as "feature enabled" so existing
    // ymls keep their behaviour (mirrors ViewKanban).
    const blockSettings = cardList.settings ?? {};
    const disableFilter = !!blockSettings.disableFilter;
    const disableSorting = !!blockSettings.disableSorting;
    const disablePagination = !!blockSettings.disablePagination;
    const showSelectionToggle = !disableActions && !blockSettings.disableBulkOperations;

    // Sort + pagination live in the filter bar's addon slot (like kanban).
    // The kanban sort/pagination controls are viewType-agnostic — they only
    // read the shared query/data atoms — so cardList reuses them directly.
    // No `orderFieldKey` is passed: cardList has no custom drag-order field.
    const filterAddons = (!disableSorting || !disablePagination || showSelectionToggle) ? (
        <>
            {!disableSorting && <ViewKanbanSort />}
            {showSelectionToggle && <ViewSelectionToggle />}
            <div className={styles.spacer} />
            {!disablePagination && <ViewPagination />}
        </>
    ) : null;

    // Mount the filter wrapper whenever there's a filterSchema OR the addons
    // need a host (e.g. filter disabled but pagination still on).
    const showFilterBar = !!view.filterSchema || !!filterAddons;

    return <div className={styles.root} data-layout={fill ? "fill" : "flow"}>
        <div>
            <ViewSelectionBar />
            {showFilterBar && <ViewFilter
                filterSchema={view.filterSchema!}
                disableFilter={disableFilter || !view.filterSchema}
                filterAddons={filterAddons}
            />}
        </div>

        <div className={styles.body}>
            <ViewCardListGrid cardList={cardList} disableActions={disableActions} slotComponents={slotComponents} fill={fill} />
        </div>
    </div>;
}
