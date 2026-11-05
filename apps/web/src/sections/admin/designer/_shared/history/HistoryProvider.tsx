import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';

/**
 * @file History coordinator: one snapshot per module plus semantic metadata.
 *
 * Designers (LayoutDesigner, ElementPlacer, future FieldEdit, …) register a
 * `setState(state)` callback. Each meaningful dispatch in a module captures
 * `prevState` and `nextState` and pushes them as a single chronological entry
 * into ONE shared past stack. Cmd+Z pops the latest entry and calls the right
 * module's setState — true linear ordering across modules, no priority hacks.
 *
 * Coalescing via `mergeKey` + `debounceMs` (default 500ms): consecutive pushes
 * from the same module with the same key within the window collapse into one
 * entry (great for keystroke streams). Labels are optional UI metadata.
 *
 * Designers MUST be wrapped in `<HistoryProvider>` — there is no fallback;
 * mounting a designer outside throws. Multiple HistoryProvider instances are
 * isolated (Pattern P) so two designers on the same page each have their own
 * history.
 */

const MAX_HISTORY = 50;

export interface HistoryEntry {
    moduleId: string;
    prevState: unknown;
    nextState: unknown;
    label?: string;
    mergeKey?: string;
    /** Timestamp until which a same-module + same-key push merges into this entry. */
    mergeUntil?: number;
}

interface InstanceState {
    past: HistoryEntry[];
    future: HistoryEntry[];
}

const instancesAtom = atom<Record<string, InstanceState>>({});
instancesAtom.debugLabel = 'HistoryProvider:instances';

const InstanceContext = createContext<string | null>(null);

/**
 * Per-instance registry of module setters. Lives in a module-level Map (keyed
 * by instanceId, then moduleId) because modules register imperatively from
 * useEffect — refs are simpler than threading callbacks through context.
 */
const setterRegistry = new Map<string, Map<string, (state: unknown) => void>>();

let instanceCounter = 0;

export function HistoryProvider({ children }: { children: React.ReactNode }) {
    const instanceId = useMemo(() => `History-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
    const setInstances = useSetAtom(instancesAtom);

    const initRef = useRef(false);
    if (!initRef.current) {
        initRef.current = true;
        setInstances((all) => ({ ...all, [instanceId]: { past: [], future: [] } }));
        setterRegistry.set(instanceId, new Map());
    }

    useEffect(() => {
        const id = instanceId;
        return () => {
            setInstances((all) => {
                const { [id]: _drop, ...rest } = all;
                return rest;
            });
            setterRegistry.delete(id);
        };
    }, [instanceId, setInstances]);

    return <InstanceContext.Provider value={instanceId}>{children}</InstanceContext.Provider>;
}

// ── Public API ───────────────────────────────────────────────────────

export interface HistoryPushArgs {
    moduleId: string;
    prevState: unknown;
    nextState: unknown;
    label?: string;
    mergeKey?: string;
    debounceMs?: number;
}

export interface HistoryAPI {
    /** Record a state transition. No-op if `prevState === nextState`. */
    push: (args: HistoryPushArgs) => void;
    /** Register a module's state setter under a stable id. Returns cleanup. */
    registerSetter: (moduleId: string, setState: (state: unknown) => void) => () => void;
    /** Pop the latest entry and restore the module's prevState. */
    undo: () => void;
    /** Pop the latest future entry and restore the module's nextState. */
    redo: () => void;
    /** Clear the entire history (e.g. after an explicit save). */
    clear: () => void;
}

export function useHistory(): HistoryAPI {
    const instanceId = useContext(InstanceContext);
    if (!instanceId) {
        throw new Error('useHistory must be used within <HistoryProvider>');
    }
    const setInstances = useSetAtom(instancesAtom);

    return useMemo<HistoryAPI>(
        () => ({
            push: ({ moduleId, prevState, nextState, label, mergeKey, debounceMs = 500 }) => {
                if (Object.is(prevState, nextState)) return;
                const now = Date.now();
                setInstances((all) => {
                    const curr = all[instanceId] ?? { past: [], future: [] };
                    const last = curr.past[curr.past.length - 1];

                    // Coalesce: same module + same mergeKey + within window → merge
                    if (
                        last
                        && mergeKey
                        && last.moduleId === moduleId
                        && last.mergeKey === mergeKey
                        && last.mergeUntil !== undefined
                        && now < last.mergeUntil
                    ) {
                        const merged: HistoryEntry = {
                            ...last,
                            nextState,
                            label: label ?? last.label,
                            mergeUntil: now + debounceMs,
                        };
                        return {
                            ...all,
                            [instanceId]: {
                                past: [...curr.past.slice(0, -1), merged],
                                future: [],
                            },
                        };
                    }

                    const entry: HistoryEntry = {
                        moduleId,
                        prevState,
                        nextState,
                        label,
                        mergeKey,
                        mergeUntil: mergeKey ? now + debounceMs : undefined,
                    };
                    const newPast = [...curr.past, entry].slice(-MAX_HISTORY);
                    return {
                        ...all,
                        [instanceId]: { past: newPast, future: [] },
                    };
                });
            },

            registerSetter: (moduleId, setState) => {
                const reg = setterRegistry.get(instanceId);
                if (!reg) {
                    // Provider unmounted; no-op cleanup.
                    return () => {};
                }
                reg.set(moduleId, setState);
                return () => {
                    const r = setterRegistry.get(instanceId);
                    if (r?.get(moduleId) === setState) r.delete(moduleId);
                };
            },

            undo: () => {
                let toRestore: HistoryEntry | null = null;
                setInstances((all) => {
                    const curr = all[instanceId];
                    if (!curr || curr.past.length === 0) return all;
                    toRestore = curr.past[curr.past.length - 1];
                    return {
                        ...all,
                        [instanceId]: {
                            past: curr.past.slice(0, -1),
                            future: [toRestore, ...curr.future].slice(0, MAX_HISTORY),
                        },
                    };
                });
                if (toRestore) {
                    const entry: HistoryEntry = toRestore;
                    const setter = setterRegistry.get(instanceId)?.get(entry.moduleId);
                    if (setter) setter(entry.prevState);
                }
            },

            redo: () => {
                let toRestore: HistoryEntry | null = null;
                setInstances((all) => {
                    const curr = all[instanceId];
                    if (!curr || curr.future.length === 0) return all;
                    toRestore = curr.future[0];
                    return {
                        ...all,
                        [instanceId]: {
                            past: [...curr.past, toRestore].slice(-MAX_HISTORY),
                            future: curr.future.slice(1),
                        },
                    };
                });
                if (toRestore) {
                    const entry: HistoryEntry = toRestore;
                    const setter = setterRegistry.get(instanceId)?.get(entry.moduleId);
                    if (setter) setter(entry.nextState);
                }
            },

            clear: () => {
                setInstances((all) => ({
                    ...all,
                    [instanceId]: { past: [], future: [] },
                }));
            },
        }),
        [instanceId, setInstances],
    );
}

export interface HistoryFlags {
    canUndo: boolean;
    canRedo: boolean;
    /** Length of the past stack (for "n changes pending" UI). */
    pastDepth: number;
}

/** Reactive flags for enabling Undo/Redo controls. */
export function useHistoryFlags(): HistoryFlags {
    const instanceId = useContext(InstanceContext);
    const flagsAtom = useMemo(
        () =>
            atom((get): HistoryFlags => {
                if (!instanceId) return { canUndo: false, canRedo: false, pastDepth: 0 };
                const curr = get(instancesAtom)[instanceId];
                if (!curr) return { canUndo: false, canRedo: false, pastDepth: 0 };
                return {
                    canUndo: curr.past.length > 0,
                    canRedo: curr.future.length > 0,
                    pastDepth: curr.past.length,
                };
            }),
        [instanceId],
    );
    return useAtomValue(flagsAtom);
}

