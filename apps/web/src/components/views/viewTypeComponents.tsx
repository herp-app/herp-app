import type { IView, IViewProps, ViewTypeKey } from "herp-types";
import type { ComponentType } from "react";
import type { ViewColumnComponent } from "./table/viewColumnComponents";
import type { CardSlotComponents } from "./cardList/ViewCardListGrid";
import ViewKanban from "./kanban/ViewKanban";
import ViewTable from "./table/ViewTable";
import ViewCardList from "./cardList/ViewCardList";
import ViewListDetail from "./listDetail/ViewListDetail";
import ViewPlanner from "./planner/ViewPlanner";
import ViewCalendar from "./calendar/ViewCalendar";

/**
 * @file The component of every view type. View.tsx picks the component from here.
 * A new view type adds its component here and its entry in viewTypeBehaviors.ts.
 * The map is read inside a function and not when this file loads. The view components import
 * each other in a circle (a view shows a display, a display can show a view). At load time a
 * component may not be there yet. A view in the designer preview gets `readOnly`.
 */

export type ViewComponentProps = {
    view: IView;
    /** Custom cell renderers of a table view. They replace column cells or add extra columns. */
    columnComponents?: ViewColumnComponent[];
    /** Slot overrides of a card list view that come from code, e.g. a live status probe. */
    slotComponents?: CardSlotComponents;
    /**
     * Shows the records without changing them: no drag, no resize, no create. The item actions
     * stay. The preview of the view designer sets it (decision 23), the calendar and the planner read it.
     */
    readOnly?: boolean;
} & IViewProps;

/** Returns the component that renders a view of the given view type. */
export function viewTypeComponentOf(key: ViewTypeKey): ComponentType<ViewComponentProps> {
    // The record makes sure that every view type has a component.
    const components: Record<ViewTypeKey, ComponentType<ViewComponentProps>> = {
        table: ViewTable,
        kanban: ViewKanban,
        cardList: ViewCardList,
        listDetail: ViewListDetail,
        planner: ViewPlanner,
        calendar: ViewCalendar,
    };
    return components[key];
}
