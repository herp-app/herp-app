import type { IEntity, IView, IViewCalendar, IViewCardList, IViewPlanner, IViewTypeConfigs, ViewTypeKey } from 'herp-types';
import type { ComponentType } from 'react';
import type { DesignerChange } from '../_shared/save/references';
import { TableColumnsEditor } from './viewSidebar/TableColumnsEditor';
import { KanbanBindingsEditor } from './viewSidebar/KanbanBindingsEditor';
import { KanbanColumnItemsEditor } from './viewSidebar/KanbanColumnItemsEditor';
import { CardListSidebar } from './viewSidebar/CardListSidebar';
import { ListDetailSidebar } from './viewSidebar/ListDetailSidebar';
import { PlannerSidebar } from './viewSidebar/PlannerSidebar';
import { CalendarSidebar } from './viewSidebar/CalendarSidebar';
import { seedKanban } from './viewTypes/kanbanSeed';

/**
 * @file The editing part of the view type registry. Every view type has one entry here with
 * its start shape and its editors in the sidebar. The texts, the picture and the references of a
 * view type are in viewTypeDesigner.ts. That file must stay free of the editors, so they are here.
 * The planner and the calendar have one form each (viewSidebar/PlannerSidebar.tsx and
 * viewSidebar/CalendarSidebar.tsx).
 */

/** What a view type gets to build its start shape. */
export interface IViewTypeSeedContext {
    /** The view as the designer holds it now. */
    view: IView;
    /** Stages a change for the next save, for example a new field. */
    pushChange: (change: DesignerChange) => void;
}

/** The start of a view type after its tile was chosen. */
export interface IViewTypeSeed<K extends ViewTypeKey> {
    /** The new view type block. It replaces the old one as a whole. */
    viewType: Pick<IViewTypeConfigs, K>;
    /** The entity with new fields, when the view type added some. */
    entity?: IEntity;
}

/** The props every sidebar editor of a view type gets. */
export interface IViewTypeEditorProps {
    view: IView;
    /** Replaces the view type block of the view. */
    onViewTypeChange: (next: IView['viewType']) => void;
}

/** One fieldset in the sidebar with an editor of the view type. */
export interface IViewTypeSidebarSection {
    /** Title of the fieldset. It is a translation key. */
    label: string;
    Editor: ComponentType<IViewTypeEditorProps>;
}

export interface IViewTypeEditor<K extends ViewTypeKey> {
    /** Builds the start shape of the view type. It runs when the tile of the view type is chosen. */
    seed: (context: IViewTypeSeedContext) => IViewTypeSeed<K>;
    /** The fieldsets of the view type in the sidebar, in their order. */
    sidebar: IViewTypeSidebarSection[];
}

export const VIEW_TYPE_EDITORS: { [K in ViewTypeKey]: IViewTypeEditor<K> } = {
    table: {
        seed: () => ({ viewType: { table: { columns: [], settings: {} } } }),
        sidebar: [{ label: 'Columns', Editor: TableColumnsEditor }],
    },
    kanban: {
        seed: seedKanban,
        sidebar: [
            { label: 'Columns', Editor: KanbanColumnItemsEditor },
            { label: 'Card & sidebar', Editor: KanbanBindingsEditor },
        ],
    },
    cardList: {
        // CardList allocates NO entity fields (unlike kanban): it renders
        // every item through a bound Display, so it only needs a display
        // pick + a column count, filled in via the sidebar. Cast through
        // unknown so the IView type accepts the in-flight shape with the
        // Display ref still empty.
        seed: () => ({ viewType: { cardList: { columnsCount: 4, settings: {} } as unknown as IViewCardList } }),
        sidebar: [{ label: 'Card & columns', Editor: CardListSidebar }],
    },
    listDetail: {
        // Like cardList, no entity fields: the list items render through a
        // Display and the pane through the detail action (or the entity's
        // default display), both picked in the sidebar.
        seed: () => ({ viewType: { listDetail: { settings: {} } } }),
        sidebar: [{ label: 'List & detail', Editor: ListDetailSidebar }],
    },
    planner: {
        // Like cardList, no entity fields: the fields are picked from the entity in the editor.
        // Cast through unknown because the fields are still empty.
        seed: () => ({ viewType: { planner: { settings: {} } as unknown as IViewPlanner } }),
        sidebar: [{ label: 'Planner', Editor: PlannerSidebar }],
    },
    calendar: {
        // No fields of its own. The time, the display and the rest are picked in the sidebar.
        // The time block is still empty, the calendar shows a hint until it is set.
        seed: () => ({ viewType: { calendar: { settings: {} } as unknown as IViewCalendar } }),
        sidebar: [{ label: 'Calendar', Editor: CalendarSidebar }],
    },
};
