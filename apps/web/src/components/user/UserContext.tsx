import { useReducer } from 'react';
import {IUser} from 'herp-types/src/dataTypes';
import Axios from "axios";
import produce from 'immer';
import axios from "axios";
import Config from "../../Config";
import { createContainer } from 'react-tracked';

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
    authenticated?: boolean;
}

const reducer = (state: IUsersState , action: Action) => {
    let newState = produce<IUsersState>(state, draft => {

        switch (action.type) {
            case "USER_LOGIN":
                draft.authToken = action.authToken;
                draft.authenticated = true;

                // Sets the Authorization header to every axios request by default
                Axios.defaults.headers.common['Authorization'] = action.authToken;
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

                break;

            case "USER_INFO":
                draft.user = action.user;
                draft.adminMode = action.adminMode ? action.adminMode : false;
                break;
        }

    });
    
    return newState;
};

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
    authToken:  "",
};

export const {
    Provider: UsersProvider,
    useTrackedState: useUserState,
    useUpdate: useUserDispatch,
} = createContainer(() => {
    return useReducer(reducer, initialState);

});