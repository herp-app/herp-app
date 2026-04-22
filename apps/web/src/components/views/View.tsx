import type { IView, IViewProps } from "herp-types";
import { useEffect } from "react";
import { getUntrackedObject } from "react-tracked";
import ViewKanban from "./kanban/ViewKanban";
import ViewTable from "./table/ViewTable";
import ViewActions from "./ViewActions";
import { useAtomValue } from "jotai";
import { viewSelectedAtom } from "./ViewContext";

type Props = {
    view: IView
} & IViewProps;

export default function View (props: Props) {
    const {view, disableActions, onSelect} = props;
    const selected = useAtomValue(viewSelectedAtom);

    useEffect(() => {
        if (onSelect) onSelect(selected);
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