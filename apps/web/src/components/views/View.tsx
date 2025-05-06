import { useEffect } from "react";
import { getUntrackedObject } from "react-tracked";
import ViewKanban from "./kanban/ViewKanban";
import ViewTable from "./table/ViewTable";
import ViewActions from "./ViewActions";
import { useViewState } from "./ViewContext";
import { IView, IViewProps } from "herp-types";

type Props = {
    view: IView
} & IViewProps;

export default function View (props: Props) {
    const {view, disableActions, onSelect} = props;
    const {selected} = useViewState();

    useEffect(() => {
        const selection = getUntrackedObject(selected);
        if (onSelect) onSelect(selection ? selection : []);
    }, [selected, onSelect]);
    
    switch (Object.keys(view.viewType).find(item => item !== "_hid")) {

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
    }

    return <>
        {JSON.stringify(view)}
    </>
}