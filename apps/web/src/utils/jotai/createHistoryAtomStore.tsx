import React from 'react';
import { atom, createStore, Provider } from 'jotai';
import { atomWithReducer } from 'jotai/utils';
import {
    type IHistoryState,
    type HistoryReducerConfig,
    buildHistoryReducer,
    createInitialHistoryState,
} from './historyReducer';

interface HistoryAtomStoreOptions<S, A extends { type: string }> extends HistoryReducerConfig<S, A> {
    name?: string;
}

/**
 * Creates atoms and a scoped Provider for undo/redo history state.
 *
 * Returns raw atoms -- use `useAtomValue(stateAtom)` and `useSetAtom(historyAtom)` directly.
 *
 * @example
 * const { historyAtom, stateAtom, HistoryProvider } = createHistoryAtomStore({
 *     innerReducer,
 *     nonHistoryActions: new Set(['SELECT', 'DESELECT', 'UNDO', 'REDO']),
 *     preserveOnUndoRedo: ['selectedPath', 'layoutSchema'],
 *     name: 'LayoutDesigner',
 * });
 *
 * // In components:
 * const state = useAtomValue(stateAtom);      // { ...present, canUndo, canRedo }
 * const dispatch = useSetAtom(historyAtom);    // dispatch({ type: 'UNDO' })
 */
export function createHistoryAtomStore<S, A extends { type: string }>(
    options: HistoryAtomStoreOptions<S, A>,
) {
    const historyReducer = buildHistoryReducer(options);

    const historyAtom = atomWithReducer<IHistoryState<S>, A>(
        undefined as unknown as IHistoryState<S>,
        historyReducer,
    );
    if (options.name) historyAtom.debugLabel = `${options.name}:history`;

    /** Derived atom: flattened present state + canUndo/canRedo */
    const stateAtom = atom((get) => {
        const h = get(historyAtom);
        return {
            ...h.present,
            canUndo: h.past.length > 0,
            canRedo: h.future.length > 0,
        };
    });
    if (options.name) stateAtom.debugLabel = `${options.name}:state`;

    function HistoryProvider({
        initialState,
        children,
    }: {
        initialState: S;
        children: React.ReactNode;
    }) {
        const store = React.useMemo(() => {
            const s = createStore();
            s.set(historyAtom, createInitialHistoryState(initialState) as any);
            return s;
        }, []); // eslint-disable-line react-hooks/exhaustive-deps

        return <Provider store={store}>{children}</Provider>;
    }

    return {
        /** Raw history atom (past/present/future). Dispatch actions via useSetAtom(historyAtom). */
        historyAtom,
        /** Derived atom: { ...present, canUndo, canRedo }. Read via useAtomValue(stateAtom). */
        stateAtom,
        /** Scoped Provider -- creates isolated store per instance. */
        HistoryProvider,
    };
}
