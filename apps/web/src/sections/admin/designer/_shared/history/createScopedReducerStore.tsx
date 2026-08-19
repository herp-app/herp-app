import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom, useStore, type Atom } from 'jotai';

/**
 * Pattern-P scoped reducer store WITHOUT internal history.
 *
 * Used by modules that hand history off to the central `<HistoryProvider>`.
 * State lives in a single global jotai atom keyed by instance id; multiple
 * Providers can coexist, each with their own slice. Synchronous read/write goes
 * through the store from context (`useStateAccess`) so the coordinator can
 * capture before/after snapshots inside a wrapped dispatch handler — reading the
 * default store instead would miss the session store the app is mounted with.
 *
 * Mirrors `createHistoryAtomStore`'s ergonomics (Provider, useState, useDispatch)
 * minus past/future tracking.
 */
export function createScopedReducerStore<S, A extends { type: string }>(opts: {
    reducer: (state: S, action: A) => S;
    name: string;
}) {
    const instancesAtom = atom<Record<string, S>>({});
    instancesAtom.debugLabel = `${opts.name}:instances`;

    const InstanceContext = createContext<string | null>(null);

    let counter = 0;

    function useInstanceState(): S | undefined {
        const instanceId = useContext(InstanceContext);
        const stateAtom = useMemo<Atom<S | undefined>>(
            () => atom((get) => (instanceId ? get(instancesAtom)[instanceId] : undefined)),
            [instanceId],
        );
        return useAtomValue(stateAtom);
    }

    function useDispatch(): (action: A) => void {
        const instanceId = useContext(InstanceContext);
        const setInstances = useSetAtom(instancesAtom);
        return useCallback(
            (action: A) => {
                if (!instanceId) return;
                setInstances((all) => {
                    const curr = all[instanceId];
                    if (curr === undefined) return all;
                    const next = opts.reducer(curr, action);
                    if (next === curr) return all;
                    return { ...all, [instanceId]: next };
                });
            },
            [instanceId, setInstances],
        );
    }

    /**
     * Synchronous read/write access to an instance's state, outside React render.
     * Bound to the store from context, so it follows the session store the app is
     * mounted with (a store swap on sign-out must not leave stale accessors behind).
     */
    function useStateAccess(): {
        getCurrentState: (instanceId: string) => S | undefined;
        setCurrentState: (instanceId: string, next: S) => void;
    } {
        const store = useStore();
        return useMemo(() => ({
            getCurrentState: (instanceId: string) => store.get(instancesAtom)[instanceId],
            setCurrentState: (instanceId: string, next: S) => {
                store.set(instancesAtom, (all) => ({ ...all, [instanceId]: next }));
            },
        }), [store]);
    }

    function Provider({ initialState, children }: { initialState: S; children: React.ReactNode }) {
        const instanceId = useMemo(() => `${opts.name}-${counter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
        const setInstances = useSetAtom(instancesAtom);

        const initRef = useRef(false);
        if (!initRef.current) {
            initRef.current = true;
            setInstances((all) => ({ ...all, [instanceId]: initialState }));
        }

        useEffect(() => {
            const id = instanceId;
            return () => {
                setInstances((all) => {
                    const { [id]: _drop, ...rest } = all;
                    return rest;
                });
            };
        }, [instanceId, setInstances]);

        return <InstanceContext.Provider value={instanceId}>{children}</InstanceContext.Provider>;
    }

    return {
        Provider,
        InstanceContext,
        instancesAtom,
        useState: useInstanceState,
        useDispatch,
        useStateAccess,
    };
}
