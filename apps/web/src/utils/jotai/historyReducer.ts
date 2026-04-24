import { produce } from 'immer';

export interface IHistoryState<S> {
    past: S[];
    present: S;
    future: S[];
    /** Last action's coalesce key (when coalescing is enabled). Internal. */
    coalesceKey?: string;
    /** Last action's timestamp in ms (when coalescing is enabled). Internal. */
    coalesceTime?: number;
}

export const MAX_HISTORY = 50;

/** Configuration for coalescing rapid similar actions into a single history entry.
 *
 * Typical use case: text-field edits fire one action per keystroke. Without coalescing,
 * every keystroke becomes its own undo step -- a single sentence takes dozens of Ctrl+Z
 * to revert. With coalescing, consecutive actions with the same key (e.g.
 * `MENU_UPDATE:${id}`) within the debounce window merge into the last history entry.
 */
export interface HistoryCoalesceConfig<A extends { type: string }> {
    /** Returns a coalesce-key for the action. Same key within `debounceMs` merges
     *  into the last history entry. Return null to disable coalescing for this action
     *  (i.e. always push a new entry). */
    getKey: (action: A) => string | null;
    /** Max time (ms) between actions for coalescing. Typical: 500-1000. */
    debounceMs: number;
}

export interface HistoryReducerConfig<S, A extends { type: string }> {
    innerReducer: (state: S, action: A) => S;
    nonHistoryActions: Set<string>;
    /** Fields to preserve from current state when undoing/redoing (UI state like selection, schema) */
    preserveOnUndoRedo: (keyof S)[];
    maxHistory?: number;
    /** Optional: coalesce rapid similar actions (e.g. keystrokes) into a single history entry. */
    coalesce?: HistoryCoalesceConfig<A>;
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
                    // Reset coalesce tracking -- next edit should start a fresh history entry
                    coalesceKey: undefined,
                    coalesceTime: undefined,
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
                    coalesceKey: undefined,
                    coalesceTime: undefined,
                };
            }
            default: {
                const newPresent = config.innerReducer(historyState.present, action);
                if (newPresent === historyState.present) return historyState;

                if (config.nonHistoryActions.has(action.type)) {
                    return { ...historyState, present: newPresent };
                }

                // Coalescing: merge consecutive similar actions into the last history entry
                // rather than pushing a new one.
                if (config.coalesce) {
                    const key = config.coalesce.getKey(action);
                    const now = Date.now();
                    if (
                        key !== null
                        && historyState.coalesceKey === key
                        && historyState.coalesceTime !== undefined
                        && now - historyState.coalesceTime < config.coalesce.debounceMs
                    ) {
                        // Same action type+target within debounce window: merge.
                        // Keep past as-is, just update present. Update coalesceTime.
                        return {
                            past: historyState.past,
                            present: newPresent,
                            future: [], // any new edit clears redo stack
                            coalesceKey: key,
                            coalesceTime: now,
                        };
                    }
                    // New coalesce series (or no coalescing for this action): push normally.
                    const newPast = [...historyState.past, historyState.present].slice(-max);
                    return {
                        past: newPast,
                        present: newPresent,
                        future: [],
                        coalesceKey: key ?? undefined,
                        coalesceTime: key !== null ? now : undefined,
                    };
                }

                // No coalescing configured: classic push.
                const newPast = [...historyState.past, historyState.present].slice(-max);
                return { past: newPast, present: newPresent, future: [] };
            }
        }
    };
}

export function createInitialHistoryState<S>(present: S): IHistoryState<S> {
    return { past: [], present, future: [] };
}
