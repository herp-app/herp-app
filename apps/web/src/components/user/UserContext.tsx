import React from 'react';
import {IUser} from 'herp-types/src/dataTypes';
import Axios from "axios";
import produce from 'immer';
import { useQueryClient } from '@tanstack/react-query'
import axios from "axios";
import Config from "../../Config";

type ActionUserLogin= {
    type: "USER_LOGIN";
    authToken: string;
}

type ActionUserTokenRefresh = {
    type: "USER_TOKEN_REFRESH";
}

type ActionUserLogout = {
    type: "USER_LOGOUT";
}

type ActionUserInfo = {
    type: "USER_INFO";
    user: IUser;
    adminMode?: boolean;
}

type Action = ActionUserLogin | ActionUserLogout | ActionUserInfo | ActionUserTokenRefresh;

export interface IUsersState {
    user: IUser;
    adminMode: boolean;
    authToken: string;
    tokenRefreshPing: number;
    authenticated?: boolean;
    dispatch: (action: Action) => void,
}

const localStorageKey: string = "authToken";
const authTokenFromLocalStorage = localStorage.getItem(localStorageKey) ? String(localStorage.getItem(localStorageKey)) : "";
Axios.defaults.headers.common['Authorization'] = authTokenFromLocalStorage;

// INITIAL STATE FOR MENU CONTEXT
let initialState: IUsersState = {
    user: {
        _hid: "",
        username: "",
        realName: "",
        email: "",
        language: "en",
        password: "",
        roles: [],
    },
    adminMode: false,
    authToken:  authTokenFromLocalStorage,
    tokenRefreshPing: 0,
    dispatch: () => {},
};

let UsersContext = React.createContext(initialState);

const UsersContextProvider = (props: {children: React.ReactNode}) => {
    const queryClient = useQueryClient();

    // CONTEXT REDUCER
    let reducer = (state: IUsersState , action: Action) => {
        let newState = produce<IUsersState>(state, draft => {

            switch (action.type) {
                case "USER_LOGIN":
                    draft.authToken = action.authToken;
                    draft.authenticated = true;
    
                    // Sets the Authorization header to every axios request by default
                    Axios.defaults.headers.common['Authorization'] = action.authToken;
                    break;

                case "USER_TOKEN_REFRESH":
                    draft.tokenRefreshPing++;
                    break;
    
                case "USER_LOGOUT":
                    axios.post(`${Config.backend_uri}/users/logout`, {});
                    draft.authToken = "";
                    draft.authenticated = false;
                    draft.user = initialState.user;
    
                    // Unset the Authorization header to every axios request
                    if (Axios?.defaults?.headers?.common) {
                        Axios.defaults.headers.common['Authorization'] = false;
                    }

                    // Clear caches to prevent unallowed access
                    queryClient.clear();
                    break;
    
                case "USER_INFO":
                    draft.user = action.user;
                    draft.adminMode = action.adminMode ? action.adminMode : false;
                    break;
            }

        });
        
        return newState;
    };

    let [state, dispatch] = React.useReducer(reducer, initialState);
    let value = { ...state, dispatch };

    return (
      <UsersContext.Provider value={value}> {props.children} </UsersContext.Provider>
    );
  };
  
  let UserContextConsumer = UsersContext.Consumer;
  
  export { UsersContext, UsersContextProvider, UserContextConsumer };