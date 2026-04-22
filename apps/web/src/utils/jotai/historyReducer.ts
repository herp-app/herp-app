import { produce } from 'immer';

export interface IHistoryState<S> {
    past: S[];
    present: S;
    future: S[];
}

export const MAX_HISTORY = 50;

export interface HistoryReducerConfig<S, A extends { type: string }> {
    innerReducer: (state: S, action: A) => S;
    nonHistoryActions: Set<string>;
    /** Fields to preserve from current state when undoing/redoing (UI state like selection, schema) */
    preserveOnUndoRedo: (keyof S)[];
    maxHistory?: number;
}

export function buildHistoryReducer<S, A extends { type: string }>(
    config: HistoryReducerConfig<S, A>,
): (historyState: IHistoryState<S>, action: A) => IHistoryState<S> {
    const max = config.maxHistory ?? MAX_HISTORY;

    const pickPreserved = (source: S): Partial<S> => {
        const result: Partial<S> = {};
        for (const key of config.preserveOnUndoRedo) {
            result[key] = source[key];
        }
        return result;
    };

    return (historyState: IHistoryState<S>, action: A): IHistoryState<S> => {
        switch (action.type) {
            case 'UNDO': {
                if (historyState.past.length === 0) return historyState;
                const previous = historyState.past[historyState.past.length - 1];
                return {
                    past: historyState.past.slice(0, -1),
                    present: {
                        ...previous,
                        ...pickPreserved(historyState.present),
                    },
                    future: [historyState.present, ...historyState.future],
                };
            }
            case 'REDO': {
                if (historyState.future.length === 0) return historyState;
                const next = historyState.future[0];
                return {
                    past: [...historyState.past, historyState.present],
                    present: {
                        ...next,
                        ...pickPreserved(historyState.present),
                    },
                    future: historyState.future.slice(1),
                };
            }
            default: {
                const newPresent = config.innerReducer(historyState.present, action);
                if (newPresent === historyState.present) return historyState;

                if (config.nonHistoryActions.has(action.type)) {
                    return { ...historyState, present: newPresent };
                }

                const newPast = [...historyState.past, historyState.present].slice(-max);
                return { past: newPast, present: newPresent, future: [] };
            }
        }
    };
}

export function createInitialHistoryState<S>(present: S): IHistoryState<S> {
    return { past: [], present, future: [] };
}
