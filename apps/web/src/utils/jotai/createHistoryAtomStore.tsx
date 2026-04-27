import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import {
    type IHistoryState,
    type HistoryReducerConfig,
    buildHistoryReducer,
    createInitialHistoryState,
} from './historyReducer';

interface HistoryAtomStoreOptions<S, A extends { type: string }> extends HistoryReducerConfig<S, A> {
    name: string;
}

/**
 * Creates a Pattern-P (scoped) + History store for designer contexts.
 *
 * All instances share ONE global atom in the default Jotai store, keyed by instance-ID.
 * This lets multiple designer instances coexist (e.g. two FormDesigners side-by-side) while
 * keeping global atoms (User, Menus, Notifications) reachable from within. No `<Provider store>`
 * shadowing.
 *
 * A React.createContext carries the active instance-ID through the subtree.
 * `useState` / `useDispatch` resolve the current instance via that context.
 *
 * @example
 * const MenuDesignerStore = createHistoryAtomStore<IMenuDesignerState, MenuDesignerAction>({
 *     innerReducer,
 *     nonHistoryActions: new Set(['SELECT_MENU', 'UNDO', 'REDO']),
 *     preserveOnUndoRedo: ['selectedMenuId', 'menuSchema'],
 *     name: 'MenuDesigner',
 * });
 *
 * // Root:
 * <MenuDesignerStore.Provider initialState={initial}>...</MenuDesignerStore.Provider>
 *
 * // In components:
 * const state = MenuDesignerStore.useHistoryState();       // { ...present, canUndo, canRedo }
 * const dispatch = MenuDesignerStore.useHistoryDispatch(); // dispatch({ type: 'UNDO' })
 */
export function createHistoryAtomStore<S, A extends { type: string }>(
    options: HistoryAtomStoreOptions<S, A>,
) {
    const historyReducer = buildHistoryReducer(options);
    const { name } = options;

    // Global atom holding every instance's history state, keyed by instance-ID.
    const historyInstancesAtom = atom<Record<string, IHistoryState<S>>>({});
    historyInstancesAtom.debugLabel = `${name}:historyInstances`;

    // React context propagating the active instance-ID through the subtree.
    const InstanceContext = React.createContext<string | null>(null);

    /**
     * Subscribe to the current instance's state. Re-renders only when the state
     * for THIS instance changes (derived atom memoized per instanceId).
     */
    function useHistoryState(): (S & { canUndo: boolean; canRedo: boolean }) | undefined {
        const instanceId = useContext(InstanceContext);
        const stateAtom = useMemo(
            () => atom((get): (S & { canUndo: boolean; canRedo: boolean }) | undefined => {
                if (!instanceId) return undefined;
                const h = get(historyInstancesAtom)[instanceId];
                if (!h) return undefined;
                return {
                    ...h.present,
                    canUndo: h.past.length > 0,
                    canRedo: h.future.length > 0,
                };
            }),
            [instanceId],
        );
        return useAtomValue(stateAtom);
    }

    /**
     * Returns a dispatch function bound to the current instance.
     * Stable reference across renders (only changes when instanceId changes).
     */
    function useHistoryDispatch(): (action: A) => void {
        const instanceId = useContext(InstanceContext);
        const setInstances = useSetAtom(historyInstancesAtom);
        return useCallback(
            (action: A) => {
                if (!instanceId) return;
                setInstances((all) => {
                    const curr = all[instanceId];
                    if (!curr) return all;
                    const next = historyReducer(curr, action);
                    if (next === curr) return all;
                    return { ...all, [instanceId]: next };
                });
            },
            [instanceId, setInstances],
        );
    }

    let instanceCounter = 0;

    /**
     * Provider: generates a unique instance-ID, seeds the atom synchronously on first render
     * (so children read the correct state on their first render), and removes the instance
     * on unmount to avoid memory leaks.
     */
    function Provider({
        initialState,
        children,
    }: {
        initialState: S;
        children: React.ReactNode;
    }) {
        const instanceId = useMemo(() => `${name}-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
        const setInstances = useSetAtom(historyInstancesAtom);

        // Synchronous initialization on first render. Using useEffect would leave the
        // instance empty during the first render, so children reading via useState would
        // transiently see `undefined` and flicker.
        const initRef = useRef(false);
        if (!initRef.current) {
            initRef.current = true;
            setInstances((all) => ({
                ...all,
                [instanceId]: createInitialHistoryState(initialState),
            }));
        }

        // Cleanup on unmount -- drop this instance's slice from the global atom.
        useEffect(() => {
            const id = instanceId;
            return () => {
                setInstances((all) => {
                    const { [id]: _, ...rest } = all;
                    return rest;
                });
            };
        }, [instanceId, setInstances]);

        return (
            <InstanceContext.Provider value={instanceId}>
                {children}
            </InstanceContext.Provider>
        );
    }

    return {
        /** Global atom holding all instances. Only export for advanced integrations
         *  (e.g. FormDesigner bridging LayoutDesigner's dispatch). */
        historyInstancesAtom,
        /** React context propagating the active instance-ID. Exported so outer designers
         *  can read the ID when bridging dispatches. */
        InstanceContext,
        /** Hook: current instance's state + canUndo/canRedo. */
        useHistoryState,
        /** Hook: dispatch fn bound to current instance. */
        useHistoryDispatch,
        /** Provider -- wrap the designer's subtree with this. */
        Provider,
    };
}
