import React from 'react';
import { Provider, createStore } from 'jotai';
import { onSessionReset } from '../utils/session/sessionResetBus';
import { resetUiStateAtom } from './AppContext';
import { resetTabStateAtom } from './tabs/TabContext';

type SessionStore = ReturnType<typeof createStore>;

/**
 * Scopes all jotai state to one session.
 *
 * Signing out has to leave nothing of the previous user behind, and enumerating
 * every atom by hand would silently rot the moment someone adds one. So a session
 * reset swaps in a brand-new store instead: all atoms fall back to their initial
 * values at once. The store doubles as the subtree's React `key`, which remounts
 * every consumer and clears component-local state (refs, effects, subscriptions)
 * along with it.
 *
 * Atoms whose initial value was read from localStorage at module load are the one
 * exception — a fresh store restores exactly those stale values, so they are reset
 * explicitly after the swap.
 */
export default function SessionScope(props: { children: React.ReactNode }) {
    const [session, setSession] = React.useState<{ store: SessionStore; id: number }>(
        () => ({ store: createStore(), id: 0 }),
    );

    React.useEffect(() => onSessionReset(({ clearPersistedState }) => {
        setSession(previous => {
            const store = createStore();
            if (clearPersistedState) {
                store.set(resetUiStateAtom);
                store.set(resetTabStateAtom);
            }
            return { store, id: previous.id + 1 };
        });
    }), []);

    return (
        <Provider key={session.id} store={session.store}>
            {props.children}
        </Provider>
    );
}
