import type { IUser } from 'herp-types';
import { atom } from 'jotai';
import Axios from "axios";
import axios from "axios";
import Config from "../../Config";

const initialUser: IUser = {
    _hid: "",
    username: "",
    realName: "",
    email: "",
    language: "en",
    password: "",
    roles: [],
};

/** Current user object */
export const userAtom = atom<IUser>(initialUser);
userAtom.debugLabel = 'User';

/** Whether the user is authenticated */
export const authenticatedAtom = atom(false);
authenticatedAtom.debugLabel = 'User:authenticated';

/** Whether admin mode is active */
export const adminModeAtom = atom(false);
adminModeAtom.debugLabel = 'User:adminMode';

/** Mark user as authenticated */
export const loginAtom = atom(null, (_get, set) => {
    set(authenticatedAtom, true);
});
loginAtom.debugLabel = 'User:login';

/** Logout: clear state + call backend + remove auth header */
export const logoutAtom = atom(null, (_get, set) => {
    axios.post(`${Config.backend_uri}/users/logout`, {});
    set(authenticatedAtom, false);
    set(userAtom, initialUser);
    if (Axios?.defaults?.headers?.common) {
        Axios.defaults.headers.common['Authorization'] = false;
    }
});
logoutAtom.debugLabel = 'User:logout';

/** Set user info and admin mode */
export const setUserInfoAtom = atom(null, (_get, set, payload: { user: IUser; adminMode?: boolean }) => {
    set(userAtom, payload.user);
    set(adminModeAtom, payload.adminMode ?? false);
});
setUserInfoAtom.debugLabel = 'User:setInfo';
