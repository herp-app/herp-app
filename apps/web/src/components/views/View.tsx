import { viewTypeKeyOf } from "herp-types";
import { useEffect } from "react";
import ViewActions from "./ViewActions";
import { viewTypeComponentOf, type ViewComponentProps } from "./viewTypeComponents";
import { useAtomValue } from "jotai";
import { viewContextWaitAtom, viewSelectedAtom } from "./ViewContext";
import ContextWaitHint from "./ContextWaitHint";
import styles from "./View.module.css";

/**
 * @file A rendered view: its actions, why it loads nothing when its filter waits in vain for a
 * context value, and the component of its view type (see viewTypeComponents.tsx).
 */

type Props = ViewComponentProps;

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
    
    // Every view type has its own component
    const viewTypeKey = viewTypeKeyOf(view);
    if (viewTypeKey) {
        const ViewTypeComponent = viewTypeComponentOf(viewTypeKey);
        return <>
            {!disableActions && <ViewActions actions={view.actions} />}
            {waitHint}
            <ViewTypeComponent {...props} />
        </>
    }

    // No view type or a view type that is not known
    return <>
        {JSON.stringify(view)}
    </>
}