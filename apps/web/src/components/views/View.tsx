import type { IView, IViewProps } from "herp-types";
import type { ViewColumnComponent } from "./table/viewColumnComponents";
import type { CardSlotComponents } from "./cardList/ViewCardListGrid";
import { useEffect } from "react";
import ViewKanban from "./kanban/ViewKanban";
import ViewTable from "./table/ViewTable";
import ViewCardList from "./cardList/ViewCardList";
import ViewListDetail from "./listDetail/ViewListDetail";
import ViewActions from "./ViewActions";
import { useAtomValue } from "jotai";
import { viewContextWaitAtom, viewSelectedAtom } from "./ViewContext";
import ContextWaitHint from "./ContextWaitHint";
import styles from "./View.module.css";

/**
 * @file A rendered view: its actions, why it loads nothing when its filter waits in vain for a
 * context value, and the table, kanban, card list or list + detail of its view type.
 */

type Props = {
    view: IView;
    /** Custom table-cell renderers — replace existing column cells or
     *  add synthetic columns. Table-view only. */
    columnComponents?: ViewColumnComponent[];
    /** Code-only card-display slot overrides (e.g. a live status probe).
     *  CardList-view only. */
    slotComponents?: CardSlotComponents;
} & IViewProps;

export default function View (props: Props) {
    const {view, disableActions, onSelect} = props;
    const selected = useAtomValue(viewSelectedAtom);
    const contextWait = useAtomValue(viewContextWaitAtom);
    // Above the view's own bars: the filter bar stays usable, so a saved filter
    // that waits in vain can be removed again.
    const waitHint = contextWait && <div className={styles.waitHint}><ContextWaitHint {...contextWait} /></div>;

    useEffect(() => {
        if (onSelect) onSelect(selected);
    }, [selected, onSelect]);
    
    switch (view.viewType && Object.keys(view.viewType).find(item => item !== "_hid")) {

        case "table":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                {waitHint}
                <ViewTable {...props} />
            </>

        case "kanban":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                {waitHint}
                <ViewKanban {...props} />
            </>

        case "cardList":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                {waitHint}
                <ViewCardList {...props} slotComponents={props.slotComponents} />
            </>

        case "listDetail":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                {waitHint}
                <ViewListDetail {...props} />
            </>
    }

    return <>
        {JSON.stringify(view)}
    </>
}