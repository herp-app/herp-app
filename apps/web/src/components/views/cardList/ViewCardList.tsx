import type { IView, IViewCardList, IViewProps } from "herp-types";
import { Box } from "@mui/material";
import ViewFilter from "../viewFilter/ViewFilter";
import ViewKanbanSort from "../kanban/ViewKanbanSort";
import ViewPagination from "../ViewPagination";
import ViewSelectionBar from "../viewSelection/ViewSelectionBar";
import ViewSelectionToggle from "../viewSelection/ViewSelectionToggle";
import ViewCardListGrid, { type CardSlotComponents } from "./ViewCardListGrid";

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
            <Box flex={1} />
            {!disablePagination && <ViewPagination />}
        </>
    ) : null;

    // Mount the filter wrapper whenever there's a filterSchema OR the addons
    // need a host (e.g. filter disabled but pagination still on).
    const showFilterBar = !!view.filterSchema || !!filterAddons;

    return <Box sx={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
    }}>
        <Box>
            <ViewSelectionBar />
            {showFilterBar && <ViewFilter
                filterSchema={view.filterSchema!}
                disableFilter={disableFilter || !view.filterSchema}
                filterAddons={filterAddons}
            />}
        </Box>

        <Box sx={{
            flex: 1,
            position: "relative",
        }}>
            <ViewCardListGrid cardList={cardList} disableActions={disableActions} slotComponents={slotComponents} />
        </Box>
    </Box>;
}
