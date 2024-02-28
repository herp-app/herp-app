import React from 'react';
import IUser from './IUser';
import Axios from "axios";
import produce from 'immer';
import { useQueryClient } from '@tanstack/react-query'

type ActionUserLogin= {
    type: "USER_LOGIN";
    authToken: string;
}

type ActionUserLoginRemember = {
    type: "USER_LOGIN_REMEMBER";
    authToken: string;
}

type ActionUserLogout= {
    type: "USER_LOGOUT";
}

type ActionUserInfo = {
    type: "USER_INFO";
    user: IUser;
    adminMode?: boolean;
}

type Action = ActionUserLogin | ActionUserLogout | ActionUserLoginRemember | ActionUserInfo;

export interface IUsersState {
    user: IUser;
    adminMode: boolean;
    authToken: string;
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
                case "USER_LOGIN_REMEMBER":
                    draft.authToken = action.authToken;
    
                    // Sets the Authorization header to every axios request by default
                    Axios.defaults.headers.common['Authorization'] = action.authToken;
                    
                    // Act if type is Remember
                    if (action.type === "USER_LOGIN_REMEMBER") {
                        localStorage.setItem(localStorageKey, action.authToken);
                    }
                    break;
    
                case "USER_LOGOUT":
                    localStorage.removeItem(localStorageKey);
                    draft.authToken = "";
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