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
import Axios from 'axios';
import type { IValues } from 'herp-types';
import Config from '../../../../../Config';
import { getLabel } from '../../../../../utils/helper';
import {
    type ChangeOp,
    type DesignerChange,
    type ResourceType,
    type SaveResult,
    ENDPOINTS,
    SAVE_ORDER,
    collectRefs,
    rewriteRefs,
    flattenRefsForWire,
} from './references';

// ── Internal store shape ──────────────────────────────────────────────

type ResourceMap = Record<string, ChangeOp>;
type ChangeStoreSnapshot = Partial<Record<ResourceType, ResourceMap>>;

const instancesAtom = atom<Record<string, ChangeStoreSnapshot>>({});
instancesAtom.debugLabel = 'DesignerSave:instances';

/**
 * Last-saved data per resource, keyed by realHid. Populated on successful
 * save; survives `clearChanges`. Lets canvas-side resolvers (FieldChip,
 * FieldEdit) fall back to the just-persisted snapshot when the loaded form
 * hasn't refetched yet — and in dryRun mode, where nothing actually persists,
 * this is the only place the saved record lives.
 *
 * Data is stored with all references rewritten to realHids (post-save
 * topology), so consumers can chain lookups (e.g. field → widgetHid → widget).
 */
type SavedSnapshotMap = Partial<Record<ResourceType, Record<string, unknown>>>;
const savedSnapshotsAtom = atom<Record<string, SavedSnapshotMap>>({});
savedSnapshotsAtom.debugLabel = 'DesignerSave:savedSnapshots';

const InstanceContext = createContext<string | null>(null);

let instanceCounter = 0;
let simHidCounter = 0;

// ── Public API types ──────────────────────────────────────────────────

export type SaveProgressEvent =
    | { phase: 'group-start'; type: ResourceType; groupTotal: number; groupDone: 0 }
    | { phase: 'op-start'; type: ResourceType; op: ChangeOp; label: string }
    | { phase: 'op-done'; type: ResourceType; op: ChangeOp; label: string; result: SaveResult; groupTotal: number; groupDone: number }
    | { phase: 'op-error'; type: ResourceType; op: ChangeOp; label: string; error: Error }
    | { phase: 'group-done'; type: ResourceType; groupTotal: number; groupDone: number }
    | { phase: 'all-done'; results: SaveResult[] }
    | { phase: 'aborted'; results: SaveResult[] };

export interface SaveOptions {
    /** Streaming callback for every save phase. Useful for progress UIs. */
    onProgress?: (event: SaveProgressEvent) => void;
    /**
     * Called when an op fails. Returns 'ignore' to skip + continue, 'stop' to
     * abort the rest of the save (pending changes stay in the store for retry).
     * If absent, the error is rethrown and the save terminates.
     */
    onError?: (event: { type: ResourceType; op: ChangeOp; label: string; error: Error }) => Promise<'ignore' | 'stop'>;
}

export interface DesignerSaveRef {
    save: (options?: SaveOptions) => Promise<SaveResult[]>;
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
    const setSavedSnapshots = useSetAtom(savedSnapshotsAtom);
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
            setSavedSnapshots((all) => {
                const { [id]: _drop, ...rest } = all;
                return rest;
            });
        };
    }, [instanceId, setInstances, setSavedSnapshots]);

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
    const save = useCallback(async (options?: SaveOptions): Promise<SaveResult[]> => {
        const snap: ChangeStoreSnapshot = await new Promise((resolve) => {
            setInstances((all) => {
                resolve(all[instanceId] ?? {});
                return all;
            });
        });
        const isDry = dryRunRef.current ?? false;
        const tempToReal = new Map<string, string>();
        const results: SaveResult[] = [];
        const onProgress = options?.onProgress;
        const onError = options?.onError;
        let aborted = false;

        outer: for (const type of SAVE_ORDER) {
            const ops = snap[type];
            if (!ops) continue;
            const all = Object.values(ops);
            // Within a group: creates → updates → deletes. Creates also
            // need a topological pass — a `field:create` for a FieldDocument
            // references its sub-fields' tempHids via `fields[]`, so those
            // sub-field creates must POST first (so their realHids are in
            // `tempToReal` by the time the parent runs through `rewriteRefs`).
            const ordered = [
                ...sortCreatesByDeps(all.filter((o) => o.kind === 'create'), type),
                ...all.filter((o) => o.kind === 'update'),
                ...all.filter((o) => o.kind === 'delete'),
            ];
            if (ordered.length === 0) continue;

            onProgress?.({ phase: 'group-start', type, groupTotal: ordered.length, groupDone: 0 });

            let groupDone = 0;
            for (const op of ordered) {
                const label = extractOpLabel(op);
                onProgress?.({ phase: 'op-start', type, op, label });
                try {
                    const result = await sendOp(type, op, tempToReal, isDry);
                    if (op.kind === 'create') tempToReal.set(op.tempHid, result.hid);
                    results.push(result);
                    groupDone++;
                    onProgress?.({ phase: 'op-done', type, op, label, result, groupTotal: ordered.length, groupDone });
                } catch (err) {
                    const error = err instanceof Error ? err : new Error(String(err));
                    enrichWithBackendMessage(error, err);
                    onProgress?.({ phase: 'op-error', type, op, label, error });
                    if (onError) {
                        const decision = await onError({ type, op, label, error });
                        if (decision === 'stop') {
                            aborted = true;
                            break outer;
                        }
                        // 'ignore' falls through to the next op.
                    } else {
                        throw error;
                    }
                }
            }
            onProgress?.({ phase: 'group-done', type, groupTotal: ordered.length, groupDone });
        }

        if (aborted) {
            onProgress?.({ phase: 'aborted', results });
        } else {
            // Capture last-saved data per realHid before clearing the
            // change-set. References inside each op are rewritten to realHids
            // so the saved snapshot reflects the post-save topology — chained
            // resolution (field → defaultInputWidget → widget data) keeps
            // working even after the change-set is gone.
            const newSnapshot: SavedSnapshotMap = {};
            for (const type of SAVE_ORDER) {
                const ops = snap[type];
                if (!ops) continue;
                for (const op of Object.values(ops)) {
                    if (op.kind === 'delete') continue;
                    const realHid = op.kind === 'create'
                        ? tempToReal.get(op.tempHid)
                        : op.hid;
                    if (!realHid) continue;
                    const data = stripHid(rewriteRefs(type, op.data, tempToReal));
                    if (!newSnapshot[type]) newSnapshot[type] = {};
                    newSnapshot[type]![realHid] = data;
                }
            }
            setSavedSnapshots((all) => ({
                ...all,
                [instanceId]: {
                    ...(all[instanceId] ?? {}),
                    ...Object.fromEntries(
                        (Object.entries(newSnapshot) as [ResourceType, Record<string, unknown>][])
                            .map(([t, m]) => [t, { ...((all[instanceId] ?? {})[t] ?? {}), ...m }]),
                    ),
                },
            }));
            clearChanges();
            onProgress?.({ phase: 'all-done', results });
        }
        onSaveRef.current?.(results);
        return results;
    }, [instanceId, setInstances, setSavedSnapshots, clearChanges]);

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

/** Strip the local `_hid` carrier from a payload — it identifies the resource
 *  client-side (tempHid for creates) but must never travel in HTTP bodies, or
 *  the backend will either persist under the tempHid or, on update, conflict
 *  with the URL-identified resource. */
function stripHid(data: unknown): unknown {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return data;
    const { _hid: _omit, ...rest } = data as Record<string, unknown>;
    return rest;
}

/**
 * Topologically order the create-ops within a resource group so that a
 * create whose data references another tempHid in the same group runs
 * **after** the referenced create. Without this, e.g. a FieldDocument's
 * `field:create` (whose `fields[]` carries sub-field tempHids) would POST
 * before its sub-fields, leaving stale tempHid refs in the persisted
 * document. Cycle-safe: any cycle is broken by skipping the back-edge.
 */
function sortCreatesByDeps(creates: ChangeOp[], type: ResourceType): ChangeOp[] {
    if (creates.length <= 1) return creates;
    const tempHidSet = new Set<string>();
    for (const op of creates) {
        if (op.kind === 'create') tempHidSet.add(op.tempHid);
    }
    const opByTempHid = new Map<string, ChangeOp>();
    const depsByTempHid = new Map<string, Set<string>>();
    for (const op of creates) {
        if (op.kind !== 'create') continue;
        opByTempHid.set(op.tempHid, op);
        const refs = collectRefs(type, op.data);
        const deps = new Set<string>();
        for (const r of refs) {
            if (r !== op.tempHid && tempHidSet.has(r)) deps.add(r);
        }
        depsByTempHid.set(op.tempHid, deps);
    }
    const sorted: ChangeOp[] = [];
    const visited = new Set<string>();
    const visiting = new Set<string>();
    const visit = (tempHid: string): void => {
        if (visited.has(tempHid) || visiting.has(tempHid)) return;
        visiting.add(tempHid);
        const deps = depsByTempHid.get(tempHid);
        if (deps) for (const d of deps) visit(d);
        visiting.delete(tempHid);
        visited.add(tempHid);
        const op = opByTempHid.get(tempHid);
        if (op) sorted.push(op);
    };
    for (const op of creates) {
        if (op.kind === 'create') visit(op.tempHid);
    }
    return sorted;
}

async function sendOp(
    type: ResourceType,
    op: ChangeOp,
    tempToReal: Map<string, string>,
    dryRun: boolean,
): Promise<SaveResult> {
    const endpoint = ENDPOINTS[type];
    // `flattenRefsForWire` collapses embedded `{ _hid, ... }` values at
    // child-collection paths (`fields[]`, `items`, `entity.fields[]`) to
    // their hid string. The persisted shape is reference-only — the
    // sub-resources are persisted separately. In-memory still keeps the
    // embedded shape for rendering; only the wire payload is flattened.
    if (op.kind === 'create') {
        const data = stripHid(flattenRefsForWire(type, rewriteRefs(type, op.data, tempToReal)));
        if (dryRun) {
            const simHid = `__sim_${type}_${simHidCounter++}`;
            // eslint-disable-next-line no-console
            console.log('[DesignerSave dryRun] POST', endpoint, { tempHid: op.tempHid, simHid, data });
            return { type, tempHid: op.tempHid, hid: simHid };
        }
        const res = await Axios.post<{ _hid?: unknown }>(`${Config.backend_uri}${endpoint}`, data);
        const realHid = String((res.data as { _hid?: unknown })?._hid ?? '');
        if (!realHid) throw new Error(`Backend response for POST ${endpoint} did not include an _hid.`);
        return { type, tempHid: op.tempHid, hid: realHid };
    }
    if (op.kind === 'update') {
        const realHid = tempToReal.get(op.hid) ?? op.hid;
        const data = stripHid(flattenRefsForWire(type, rewriteRefs(type, op.data, tempToReal)));
        if (dryRun) {
            // eslint-disable-next-line no-console
            console.log('[DesignerSave dryRun] PUT', `${endpoint}/${realHid}`, { data });
            return { type, hid: realHid };
        }
        await Axios.put(`${Config.backend_uri}${endpoint}/${realHid}`, data);
        return { type, hid: realHid };
    }
    // delete
    const realHid = tempToReal.get(op.hid) ?? op.hid;
    if (dryRun) {
        // eslint-disable-next-line no-console
        console.log('[DesignerSave dryRun] DELETE', `${endpoint}/${realHid}`);
        return { type, hid: realHid };
    }
    await Axios.delete(`${Config.backend_uri}${endpoint}/${realHid}`);
    return { type, hid: realHid };
}

/** Axios error responses carry the backend's structured error in
 *  `response.data` — usually `{ errorText, message, name, … }`. Hoist that
 *  text onto `error.message` so the SaveModal shows the real validation
 *  failure ("Default Input Widget must be a string") instead of the generic
 *  "Request failed with status code 400". Idempotent — safe even if the
 *  error isn't an Axios error. */
function enrichWithBackendMessage(error: Error, raw: unknown): void {
    if (!Axios.isAxiosError(raw)) return;
    const data = raw.response?.data as
        | { errorText?: unknown; message?: unknown; name?: unknown }
        | undefined;
    if (!data || typeof data !== 'object') return;
    const text = typeof data.errorText === 'string' ? data.errorText
        : typeof data.message === 'string' ? data.message
        : undefined;
    if (!text) return;
    const status = raw.response?.status;
    error.message = status ? `${text} (HTTP ${status})` : text;
}

/** Best-effort human label for a ChangeOp — used in the SaveModal log. Uses
 *  `getLabel`'s auto-detect (title → label → name → email → number) and falls
 *  back to the hid/tempHid. */
function extractOpLabel(op: ChangeOp): string {
    if (op.kind !== 'delete' && op.data && typeof op.data === 'object') {
        const label = getLabel(op.data as IValues);
        if (label) return label;
    }
    return op.kind === 'create' ? op.tempHid : op.hid;
}

// ── Hooks ─────────────────────────────────────────────────────────────

interface DesignerSaveApi {
    pushChange: (change: DesignerChange) => void;
    mergeChanges: (changes: DesignerChange[]) => void;
    clearChanges: () => void;
    save: (options?: SaveOptions) => Promise<SaveResult[]>;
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
 * Last-saved data for a resource (keyed by realHid). Returns undefined if the
 * resource hasn't been saved this session. Use as a fallback when the loaded
 * fetch hasn't caught up yet (real saves) or never will (dryRun).
 */
export function useSavedSnapshot<T = unknown>(type: ResourceType, hid: string): T | undefined {
    const instanceId = useContext(InstanceContext);
    const selector = useMemo(
        () =>
            atom((get): T | undefined => {
                if (!instanceId) return undefined;
                const all = get(savedSnapshotsAtom);
                return all[instanceId]?.[type]?.[hid] as T | undefined;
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
