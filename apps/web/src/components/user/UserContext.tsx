import type { IUser } from 'herp-types';
import { atom } from 'jotai';
import axios from "axios";
import Config from "../../Config";
import { resetClientState } from "../../utils/resetClientState";
import { requestSessionReset } from "../../utils/session/sessionResetBus";
import { clearUserScopedStorage, getLastUserHid, setLastUserHid } from "../../utils/session/userScopedStorage";
import { queryClient } from "../../utils/queryClient";
import { resetUiStateAtom } from "../../app/AppContext";
import { resetTabStateAtom } from "../../app/tabs/TabContext";
import { resetFiredWorkflowJobsAtom } from "../workflowTasks/TaskInboxContext";

/**
 * @file Global user atoms (Pattern S): the signed-in user, authentication and admin mode, plus
 * login, logout and user-info writers that drop the previous user's state on a session end or a
 * user switch, and the loader of /users/info.
 */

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

/** Why the session is ending — an explicit sign-out clears the workspace, an
 *  expired session keeps it so the returning user finds their tabs again. */
export type LogoutReason = "user" | "session-expired";

/** Logout: clear state + call backend + drop every trace of the session */
export const logoutAtom = atom(null, (get, set, reason: LogoutReason = "user") => {
    const wasSignedIn = get(authenticatedAtom) || !!get(userAtom)._hid;

    // Uses the refresh cookie for authentication, so it does not depend on the
    // access token we are about to drop.
    void axios.post(`${Config.backend_uri}/users/logout`, {}).catch(() => undefined);

    set(authenticatedAtom, false);
    set(userAtom, initialUser);

    const clearPersistedState = reason === "user";
    resetClientState({ clearPersistedState });

    // Nobody was signed in — this is a failed token refresh on a cold start, not
    // the end of a session. Remounting here would reconnect the root context
    // socket, fail its refresh again and loop; and there is no session state to
    // drop anyway.
    if (!wasSignedIn) return;

    // Hands over to SessionScope, which swaps in a fresh jotai store and remounts
    // the app — that is what actually drops the atoms and component state.
    requestSessionReset({ clearPersistedState });
});
logoutAtom.debugLabel = 'User:logout';

/** Set user info and admin mode */
export const setUserInfoAtom = atom(null, (_get, set, payload: { user: IUser; adminMode?: boolean }) => {
    // A session can also end without an explicit sign-out (expired refresh token),
    // and then someone else signs in. Catch that here: whatever the previous user
    // left behind — cached configuration, their workspace — must not carry over.
    const hid = String(payload.user._hid ?? "");
    const previousHid = getLastUserHid();
    if (hid && previousHid && previousHid !== hid) {
        queryClient.clear();
        clearUserScopedStorage();
        set(resetUiStateAtom);
        set(resetTabStateAtom);
        set(resetFiredWorkflowJobsAtom);
    }
    if (hid) setLastUserHid(hid);

    set(userAtom, payload.user);
    set(adminModeAtom, payload.adminMode ?? false);
});
setUserInfoAtom.debugLabel = 'User:setInfo';

/** The answer of GET /users/info. */
type UserInfoAnswer = { user: IUser; adminMode?: boolean };

/**
 * Loads the signed-in user from /users/info and sets it with setUserInfoAtom. The login uses it
 * and the profile after a save, so a new language or time zone works at once. Gives true when the
 * user was set. A failed request throws, the caller decides what that means.
 */
export const loadUserInfoAtom = atom(null, async (_get, set): Promise<boolean> => {
    const userInfo = await axios.get<UserInfoAnswer>(Config.backend_uri + '/users/info', {});
    if (userInfo.status !== 200) return false;
    set(setUserInfoAtom, { user: userInfo.data.user, adminMode: userInfo.data.adminMode });
    return true;
});
loadUserInfoAtom.debugLabel = 'User:loadInfo';
