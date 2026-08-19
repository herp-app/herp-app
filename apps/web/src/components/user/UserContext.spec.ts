import type { IUser } from 'herp-types';
import { vi } from 'vitest';
import { createStore } from 'jotai';

vi.mock('axios');

import Axios from 'axios';
import { queryClient } from '../../utils/queryClient';
import { getAccessToken } from '../../utils/tokenManager';
import { onSessionReset, type SessionResetOptions } from '../../utils/session/sessionResetBus';
import { resetSockets } from '../../utils/socket/useSocketConnection';
import { authenticatedAtom, logoutAtom, setUserInfoAtom, userAtom } from './UserContext';

vi.mock('../../utils/socket/useSocketConnection', () => ({
    resetSockets: vi.fn(),
}));

const AxiosMock = Axios as unknown as { post: ReturnType<typeof vi.fn> };

function signedInUser(hid: string): IUser {
    return {
        _hid: hid,
        username: 'user',
        realName: 'User',
        email: 'user@example.com',
        language: 'en',
        password: '',
        roles: [],
    };
}

/** Signs a user in on a fresh store and seeds a cached query + workspace state. */
function seedSession(hid: string) {
    const store = createStore();
    store.set(userAtom, signedInUser(hid));
    store.set(authenticatedAtom, true);
    queryClient.setQueryData(['/personas'], [{ name: 'admin' }]);
    localStorage.setItem('ui', JSON.stringify({ persona: { name: 'admin' } }));
    localStorage.setItem('tabs', JSON.stringify({ tabs: [] }));
    return store;
}

describe('logoutAtom', () => {
    let resets: SessionResetOptions[];
    let unsubscribe: () => void;

    beforeEach(() => {
        AxiosMock.post = vi.fn().mockResolvedValue({ data: {} });
        resets = [];
        unsubscribe = onSessionReset(options => { resets.push(options); });
    });

    afterEach(() => {
        unsubscribe();
        queryClient.clear();
        localStorage.clear();
        vi.clearAllMocks();
    });

    it('drops the query cache, the access token and the sockets', () => {
        const store = seedSession('User.1');

        store.set(logoutAtom, 'user');

        expect(queryClient.getQueryData(['/personas'])).toBeUndefined();
        expect(getAccessToken()).toBe('');
        expect(resetSockets).toHaveBeenCalled();
        expect(store.get(userAtom)._hid).toBe('');
        expect(store.get(authenticatedAtom)).toBe(false);
    });

    it('clears the persisted workspace on an explicit sign-out', () => {
        const store = seedSession('User.1');

        store.set(logoutAtom, 'user');

        expect(localStorage.getItem('ui')).toBeNull();
        expect(localStorage.getItem('tabs')).toBeNull();
        expect(resets).toEqual([{ clearPersistedState: true }]);
    });

    it('keeps the persisted workspace when the session merely expired', () => {
        const store = seedSession('User.1');

        store.set(logoutAtom, 'session-expired');

        expect(localStorage.getItem('tabs')).not.toBeNull();
        expect(resets).toEqual([{ clearPersistedState: false }]);
    });

    it('requests no session reset when nobody was signed in', () => {
        // A failed token refresh on a cold start: remounting would only restart
        // the failing refresh and loop.
        const store = createStore();

        store.set(logoutAtom, 'session-expired');

        expect(resets).toEqual([]);
    });
});

describe('setUserInfoAtom', () => {
    afterEach(() => {
        queryClient.clear();
        localStorage.clear();
    });

    it('wipes the predecessor state when a different user signs in', () => {
        const store = createStore();
        store.set(setUserInfoAtom, { user: signedInUser('User.1') });

        queryClient.setQueryData(['/personas'], [{ name: 'admin' }]);
        localStorage.setItem('tabs', JSON.stringify({ tabs: [] }));

        store.set(setUserInfoAtom, { user: signedInUser('User.2') });

        expect(queryClient.getQueryData(['/personas'])).toBeUndefined();
        expect(localStorage.getItem('tabs')).toBeNull();
    });

    it('keeps the workspace when the same user signs back in', () => {
        const store = createStore();
        store.set(setUserInfoAtom, { user: signedInUser('User.1') });

        localStorage.setItem('tabs', JSON.stringify({ tabs: [] }));

        store.set(setUserInfoAtom, { user: signedInUser('User.1') });

        expect(localStorage.getItem('tabs')).not.toBeNull();
    });
});
