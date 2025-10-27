import type { ILayoutState } from 'herp-types';
import React from 'react';
import { createContainer } from 'react-tracked';

type ActionLayoutSet = {
    type: "LAYOUT_SET";
    layouts: ILayoutState["layouts"];
}

type Actions = ActionLayoutSet;

const reducer = (state: ILayoutState , action: Actions) => {
    let newState: ILayoutState = {...{}, ...state};

    switch (action.type) {
        case "LAYOUT_SET":
            newState.layouts = action.layouts;
            break;
    }

    return newState;
};

export const {
    Provider: LayoutProvider,
    useTrackedState: useLayoutState,
    useUpdate: useLayoutDispatch,
} = createContainer<
    ILayoutState, 
    (...args: any[]) => any, 
    {
        layouts: ILayoutState["layouts"], 
        loading?: boolean
    }
>(({ 
    layouts, 
    loading 
}) => React.useReducer(reducer, { layouts, loading }));