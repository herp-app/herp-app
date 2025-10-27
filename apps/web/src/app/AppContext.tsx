import type IAppState from './IApp';
import type { IAppStateMenu } from './IApp';
import React from 'react';
import { createContainer } from 'react-tracked';
import * as _ from "lodash";
import produce from 'immer';

type ActionAppSetMenu = {
    type: "APP_SET_MENU";
    menu: IAppStateMenu;
}

type ActionAppSetMenuWidth = {
    type: "APP_SET_MENU_WIDTH";
    width: number;
}

type ActionAppSetSidebarRightWidth = {
    type: "APP_SET_SIDEBAR_RIGHT_WIDTH";
    key: string;
    width: number;
}

type ActionAppSetMode = {
    type: "APP_SET_MODE";
    mode: IAppState["appMode"];
}

type ActionAppSetPersona = {
    type: "APP_SET_PERSONA";
    persona: IAppState["persona"];
}

type ActionAppSetWidget = {
    type: "APP_SET_WIDGET";
    key: string;
    value: unknown;
}

type Actions = ActionAppSetMenu
                        | ActionAppSetMenuWidth
                        | ActionAppSetSidebarRightWidth
                        | ActionAppSetWidget
                        | ActionAppSetPersona
                        | ActionAppSetMode;

const localStorageKey: string = "app";

let initialState: IAppState = _.merge(
    {
        appMode: "user",
        persona: undefined,
        menus: [],
        ui: {
            menuMode: "normal",
            menuWidth: 300,
            sidebarRightWidth: {},
        },
        widgets: {},
    },
    JSON.parse(localStorage.getItem(localStorageKey) ? String(localStorage.getItem(localStorageKey)) : "{}"),
);

const reducer = (state: IAppState , action: Actions) => {
    const newState = produce(state, (draft) => {
        switch (action.type) {
            case "APP_SET_MENU":
                const index = draft.menus.findIndex(item => item._hid === action.menu._hid);
                if (index >= 0) {
                    draft.menus[index] = action.menu;
                } else {
                    draft.menus.push(action.menu);
                }
                break;
    
            case "APP_SET_MENU_WIDTH":
                if (action.width <= 60) {
                    draft.ui.menuWidth = 60;
                    draft.ui.menuMode = "icon";
                } else if (action.width >= 200) {
                    draft.ui.menuWidth = action.width;
                    draft.ui.menuMode = "normal";
                }
                break;

            case "APP_SET_SIDEBAR_RIGHT_WIDTH": 
                draft.ui.sidebarRightWidth[action.key] = action.width;
                break;

            case "APP_SET_MODE": 
                draft.appMode = action.mode;
                break;

            case "APP_SET_PERSONA": 
                draft.persona = action.persona;
                break;

            case "APP_SET_WIDGET": 
                draft.widgets[action.key] = action.value;
                break;
        }

    })

    

    // Save to LocalStorage
    localStorage.setItem(localStorageKey, JSON.stringify(newState));

    return newState;
};

const useValue = () => React.useReducer(reducer, initialState);

export const {
    Provider: AppProvider,
    useTrackedState: useAppState,
    useUpdate: useAppDispatch,
} = createContainer(useValue);