import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
} from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import {
    type ChangeOp,
    type DesignerChange,
    type ResourceType,
    type SaveResult,
    ENDPOINTS,
    SAVE_ORDER,
    rewriteRefs,
} from './references';

// ── Internal store shape ──────────────────────────────────────────────

type ResourceMap = Record<string, ChangeOp>;
type ChangeStoreSnapshot = Partial<Record<ResourceType, ResourceMap>>;

const instancesAtom = atom<Record<string, ChangeStoreSnapshot>>({});
instancesAtom.debugLabel = 'DesignerSave:instances';

const InstanceContext = createContext<string | null>(null);

let instanceCounter = 0;
let simHidCounter = 0;

// ── Public API types ──────────────────────────────────────────────────

export interface DesignerSaveRef {
    save: () => Promise<SaveResult[]>;
    getChanges: () => DesignerChange[];
}

export interface DesignerSaveProps {
    onChange?: (changes: DesignerChange[]) => void;
    onSave?: (saved: SaveResult[]) => void;
    saveRef?: React.Ref<DesignerSaveRef>;
    /**
     * When true, save() does not hit the backend — it console.logs the planned
     * request payload per op and assigns synthetic real hids (`__sim_<type>_<n>`)
     * so dependency rewrites still flow through subsequent ops.
     */
    dryRun?: boolean;
    children: React.ReactNode;
}

// ── Helpers ───────────────────────────────────────────────────────────

function snapshotToList(snap: ChangeStoreSnapshot): DesignerChange[] {
    const out: DesignerChange[] = [];
    for (const [type, ops] of Object.entries(snap) as [ResourceType, ResourceMap | undefined][]) {
        if (!ops) continue;
        for (const op of Object.values(ops)) {
            out.push({ type, op });
        }
    }
    return out;
}

function keyForOp(op: ChangeOp): string {
    return op.kind === 'create' ? op.tempHid : op.hid;
}

// ── Provider ──────────────────────────────────────────────────────────

export function DesignerSave({ onChange, onSave, saveRef, dryRun, children }: DesignerSaveProps) {
    const instanceId = useMemo(() => `DesignerSave-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
    const setInstances = useSetAtom(instancesAtom);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onSaveRef = useRef(onSave);
    onSaveRef.current = onSave;
    const dryRunRef = useRef(dryRun);
    dryRunRef.current = dryRun;

    // Synchronous init so children read the correct (empty) snapshot on first render.
    const initRef = useRef(false);
    if (!initRef.current) {
        initRef.current = true;
        setInstances((all) => ({ ...all, [instanceId]: {} }));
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

    // Stable api closures: read latest state via setter callback, never via stale closure.
    const pushChange = useCallback(
        (change: DesignerChange) => {
            setInstances((all) => {
                const curr = all[instanceId] ?? {};
                const ops: ResourceMap = { ...(curr[change.type] ?? {}) };
                if (change.op.kind === 'delete') {
                    // If the same hid had a pending create, deleting cancels both.
                    if (ops[change.op.hid]?.kind === 'create') {
                        delete ops[change.op.hid];
                    } else {
                        ops[change.op.hid] = change.op;
                    }
                } else if (change.op.kind === 'update') {
                    const existing = ops[change.op.hid];
                    if (existing?.kind === 'create') {
                        // Update for a still-pending create (tempHid never reached
                        // the backend yet) — fold the update's full snapshot into
                        // the create so save still POSTs and downstream readers
                        // (`useChange`) keep seeing a create op.
                        ops[change.op.hid] = {
                            kind: 'create',
                            tempHid: existing.tempHid,
                            data: change.op.data,
                        };
                    } else {
                        ops[change.op.hid] = change.op;
                    }
                } else {
                    ops[keyForOp(change.op)] = change.op;
                }
                const nextSnap: ChangeStoreSnapshot = { ...curr, [change.type]: ops };
                const next = { ...all, [instanceId]: nextSnap };
                queueMicrotask(() => onChangeRef.current?.(snapshotToList(nextSnap)));
                return next;
            });
        },
        [instanceId, setInstances],
    );

    const mergeChanges = useCallback(
        (changes: DesignerChange[]) => {
            setInstances((all) => {
                const curr = all[instanceId] ?? {};
                const next: ChangeStoreSnapshot = { ...curr };
                for (const change of changes) {
                    const ops: ResourceMap = { ...(next[change.type] ?? {}) };
                    if (change.op.kind === 'delete' && ops[change.op.hid]?.kind === 'create') {
                        delete ops[change.op.hid];
                    } else if (change.op.kind === 'update' && ops[change.op.hid]?.kind === 'create') {
                        // Same fold-into-create logic as `pushChange`.
                        const existing = ops[change.op.hid] as Extract<ChangeOp, { kind: 'create' }>;
                        ops[change.op.hid] = {
                            kind: 'create',
                            tempHid: existing.tempHid,
                            data: change.op.data,
                        };
                    } else {
                        ops[keyForOp(change.op)] = change.op;
                    }
                    next[change.type] = ops;
                }
                const all2 = { ...all, [instanceId]: next };
                queueMicrotask(() => onChangeRef.current?.(snapshotToList(next)));
                return all2;
            });
        },
        [instanceId, setInstances],
    );

    const clearChanges = useCallback(() => {
        setInstances((all) => ({ ...all, [instanceId]: {} }));
    }, [instanceId, setInstances]);

    // save() reads snapshot via setter callback and returns results.
    const save = useCallback(async (): Promise<SaveResult[]> => {
        const snap: ChangeStoreSnapshot = await new Promise((resolve) => {
            setInstances((all) => {
                resolve(all[instanceId] ?? {});
                return all;
            });
        });
        const isDry = dryRunRef.current ?? false;
        const tempToReal = new Map<string, string>();
        const results: SaveResult[] = [];

        for (const type of SAVE_ORDER) {
            const ops = snap[type];
            if (!ops) continue;
            const all = Object.values(ops);
            const ordered = [
                ...all.filter((o) => o.kind === 'create'),
                ...all.filter((o) => o.kind === 'update'),
                ...all.filter((o) => o.kind === 'delete'),
            ];
            for (const op of ordered) {
                const result = await sendOp(type, op, tempToReal, isDry);
                if (op.kind === 'create') tempToReal.set(op.tempHid, result.hid);
                results.push(result);
            }
        }

        clearChanges();
        onSaveRef.current?.(results);
        return results;
    }, [instanceId, setInstances, clearChanges]);

    const getChanges = useCallback((): DesignerChange[] => {
        let result: DesignerChange[] = [];
        setInstances((all) => {
            result = snapshotToList(all[instanceId] ?? {});
            return all;
        });
        return result;
    }, [instanceId, setInstances]);

    useImperativeHandle(
        saveRef,
        () => ({ save, getChanges }),
        [save, getChanges],
    );

    const apiValue = useMemo(
        () => ({ pushChange, mergeChanges, clearChanges, save, getChanges }),
        [pushChange, mergeChanges, clearChanges, save, getChanges],
    );

    return (
        <InstanceContext.Provider value={instanceId}>
            <DesignerSaveApiContext.Provider value={apiValue}>{children}</DesignerSaveApiContext.Provider>
        </InstanceContext.Provider>
    );
}

// ── Op dispatch ───────────────────────────────────────────────────────

async function sendOp(
    type: ResourceType,
    op: ChangeOp,
    tempToReal: Map<string, string>,
    dryRun: boolean,
): Promise<SaveResult> {
    const endpoint = ENDPOINTS[type];
    if (op.kind === 'create') {
        const data = rewriteRefs(type, op.data, tempToReal);
        if (dryRun) {
            const simHid = `__sim_${type}_${simHidCounter++}`;
            // eslint-disable-next-line no-console
            console.log('[DesignerSave dryRun] POST', endpoint, { tempHid: op.tempHid, simHid, data });
            return { type, tempHid: op.tempHid, hid: simHid };
        }
        throw new Error('DesignerSave: real save not yet implemented; use dryRun.');
    }
    if (op.kind === 'update') {
        const realHid = tempToReal.get(op.hid) ?? op.hid;
        const data = rewriteRefs(type, op.data, tempToReal);
        if (dryRun) {
            // eslint-disable-next-line no-console
            console.log('[DesignerSave dryRun] PUT', `${endpoint}/${realHid}`, { data });
            return { type, hid: realHid };
        }
        throw new Error('DesignerSave: real save not yet implemented; use dryRun.');
    }
    // delete
    const realHid = tempToReal.get(op.hid) ?? op.hid;
    if (dryRun) {
        // eslint-disable-next-line no-console
        console.log('[DesignerSave dryRun] DELETE', `${endpoint}/${realHid}`);
        return { type, hid: realHid };
    }
    throw new Error('DesignerSave: real save not yet implemented; use dryRun.');
}

// ── Hooks ─────────────────────────────────────────────────────────────

interface DesignerSaveApi {
    pushChange: (change: DesignerChange) => void;
    mergeChanges: (changes: DesignerChange[]) => void;
    clearChanges: () => void;
    save: () => Promise<SaveResult[]>;
    getChanges: () => DesignerChange[];
}

const DesignerSaveApiContext = createContext<DesignerSaveApi | null>(null);

export function useDesignerSave(): DesignerSaveApi {
    const ctx = useContext(DesignerSaveApiContext);
    if (!ctx) throw new Error('useDesignerSave must be used within <DesignerSave>');
    return ctx;
}

/**
 * Subscribe to all pending changes. Re-renders on every change in this scope.
 * Use sparingly — prefer `useChange(type, hid)` for fine-grained reads.
 */
export function useChanges(): DesignerChange[] {
    const instanceId = useContext(InstanceContext);
    const selector = useMemo(
        () =>
            atom((get): DesignerChange[] => {
                if (!instanceId) return [];
                const snap = get(instancesAtom)[instanceId];
                return snap ? snapshotToList(snap) : [];
            }),
        [instanceId],
    );
    return useAtomValue(selector);
}

/**
 * Subscribe to a single resource's pending op. Returns undefined if no change.
 * Re-renders only when that specific op changes.
 */
export function useChange(type: ResourceType, hid: string): ChangeOp | undefined {
    const instanceId = useContext(InstanceContext);
    const selector = useMemo(
        () =>
            atom((get): ChangeOp | undefined => {
                if (!instanceId) return undefined;
                const snap = get(instancesAtom)[instanceId];
                return snap?.[type]?.[hid];
            }),
        [instanceId, type, hid],
    );
    return useAtomValue(selector);
}

/**
 * Reset the simulated-hid counter. Useful in tests for deterministic output.
 */
export function _resetSimHidCounterForTests(): void {
    simHidCounter = 0;
}
