import type { IView, IViewProps } from "herp-types";
import type { ViewColumnComponent } from "./table/viewColumnComponents";
import { useEffect } from "react";
import ViewKanban from "./kanban/ViewKanban";
import ViewTable from "./table/ViewTable";
import ViewCardList from "./cardList/ViewCardList";
import ViewActions from "./ViewActions";
import { useAtomValue } from "jotai";
import { viewSelectedAtom } from "./ViewContext";

type Props = {
    view: IView;
    /** Custom table-cell renderers — replace existing column cells or
     *  add synthetic columns. Table-view only. */
    columnComponents?: ViewColumnComponent[];
} & IViewProps;

export default function View (props: Props) {
    const {view, disableActions, onSelect} = props;
    const selected = useAtomValue(viewSelectedAtom);

    useEffect(() => {
        if (onSelect) onSelect(selected);
    }, [selected, onSelect]);
    
    switch (view.viewType && Object.keys(view.viewType).find(item => item !== "_hid")) {

        case "table":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                <ViewTable {...props} />
            </>

        case "kanban":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                <ViewKanban {...props} />
            </>

        case "cardList":
            return <>
                {!disableActions && <ViewActions actions={view.actions} />}
                <ViewCardList {...props} />
            </>
    }

    return <>
        {JSON.stringify(view)}
    </>
}