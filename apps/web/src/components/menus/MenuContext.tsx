import type { IMenu } from 'herp-types';
import React from 'react';
import {produce} from "immer";
import { createContainer } from 'react-tracked';

type ActionSetMenusComplete = {
    type: "SET_MENUS_COMPLETE";
    menus: Array<IMenu>;
}

type ActionSetMenus = {
    type: "SET_MENUS";
    menus: Array<IMenu>;
}
type ActionAddWillNavigateHook = {
    type: "ADD_WILL_NAVIGATE_HOOK";
    hook: (next: () => void) => void;
}
type ActionRemoveWillNavigateHook = {
    type: "REMOVE_WILL_NAVIGATE_HOOK";
    hook: (next: () => void) => void;
}

type Action = ActionSetMenus 
                        | ActionAddWillNavigateHook
                        | ActionRemoveWillNavigateHook
                        | ActionSetMenusComplete;

export interface IMenusState {
    menus: Array<IMenu>,
    willNavigateHooks: Array<(next: () => void) => void>,
    dispatch: (action: Action) => void,
}

// INITIAL STATE FOR MENU CONTEXT
let initialState: IMenusState = {
    menus: [],
    willNavigateHooks: [],
    dispatch: () => {},
};

    // CONTEXT REDUCER
    const reducer = (state: IMenusState , action: Action) => {
        let newState: IMenusState = produce(state, draftState => {
            switch (action.type) {
                case "SET_MENUS_COMPLETE":
                    draftState.menus = action.menus;
                break;
                case "SET_MENUS":
                    for (const menu of action.menus) {
                        if (draftState.menus.findIndex(item => menu._hid === item._hid) === -1) {
                            draftState.menus.push(menu);
                        }
                    }
                    break;
                case "ADD_WILL_NAVIGATE_HOOK":
                    const index = draftState.willNavigateHooks.findIndex(hook => hook === action.hook);
                    if (index === -1) {
                        draftState.willNavigateHooks.push(action.hook);
                    }
                    break;
                case "REMOVE_WILL_NAVIGATE_HOOK":
                    const indexToRemove = draftState.willNavigateHooks.findIndex(hook => hook === action.hook);
                    draftState.willNavigateHooks.splice(indexToRemove, 1);
                    break;
            }
        });
        return newState;
    };

    const useValue = () => React.useReducer(reducer, initialState);


    export const {
        Provider: MenuProvider,
        useTrackedState: useMenuState,
        useUpdate: useMenuDispatch,
    } = createContainer(useValue);