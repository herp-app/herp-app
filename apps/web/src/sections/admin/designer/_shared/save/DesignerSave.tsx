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
import type { IBundle, IField, IFieldWidget, IListResponse, IValues, IFieldMigrationDecision } from 'herp-types';
import { toDecision, type DraftFieldMigration } from './fieldMigration/types';
import Config from '../../../../../Config';
import { queryClient } from '../../../../../Initializer';
import { getLabel } from '../../../../../utils/helper';
import { BUNDLE_LIST_PATH, bundleNameOf, bundleNamesByHid, contentPathOf, unwrapList } from '../../../../../utils/bundleDirectory';
import { QUIET_FORBIDDEN } from '../../../../../utils/quietStatuses';
import { useFieldResolver } from '../field/FieldResolver';
import type { DesignerStoreApi } from '../field/DesignerStore';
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

/**
 * @file DesignerSave: the save boundary of every designer. It collects the
 * pending changes, saves them to the API in dependency order and rewrites
 * tempHids to the real hids. Before a save it drops the "new required field"
 * question for an entity without records. It counts them under the bundle name
 * from the bundle list.
 */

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

/**
 * Monotonic counter per DesignerSave instance, bumped after every successful
 * save. Consumers that need to invalidate stale local state (e.g. the
 * `<FieldEdit>` form's atoms still holding pre-save tempHid widget refs) read
 * this through `useSaveVersion()` and react to changes — typically by
 * folding the version into a remount-key.
 */
const saveVersionAtom = atom<Record<string, number>>({});
saveVersionAtom.debugLabel = 'DesignerSave:saveVersion';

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
    /**
     * Called before any op is sent when field changes imply data migrations (rename/type/default/
     * remove). Returns the chosen decisions (transmitted with the field/entity ops) or 'cancel' to
     * abort the save with the change-set intact. If field migrations are detected but no handler is
     * wired, the save throws — every real save entry point wires this.
     */
    onMigrationReview?: (drafts: Array<DraftFieldMigration>) => Promise<Array<DraftFieldMigration> | 'cancel'>;
    /** The entity a field edit belongs to, so its data migrations can name the target collection. */
    entityName?: string;
    /** That entity's bundle (hid). Only used to ask whether it holds any records yet. */
    entityBundle?: string;
}

/**
 * Drop the "a new required field needs a value" question for an entity that holds no records.
 *
 * Nearly every field is required, so asking on every creation would make the review a reflex to
 * click away — and on an entity being built for the first time there is genuinely nothing to fill.
 * Asking exactly when something exists to fill keeps the question meaningful.
 *
 * One count, only when such a draft is present, and only when the caller said which entity this is.
 * Any failure keeps the drafts: being asked needlessly is a nuisance, not being asked silently
 * leaves records short of a value they are supposed to have.
 *
 * Exported for its spec.
 */
export async function withoutEmptyEntityCreates(
    drafts: Array<DraftFieldMigration>,
    options?: SaveOptions,
): Promise<Array<DraftFieldMigration>> {
    const creates = drafts.filter((draft) => draft.kind === 'setDefault' && draft.isNewField);
    if (creates.length === 0) {
        return drafts;
    }

    const entityName = options?.entityName;
    const bundleHid = options?.entityBundle;
    if (!entityName || !bundleHid) {
        return drafts;
    }

    try {
        // The entity keeps its bundle as a hid, and the bundle list gives its name. It is the
        // cached list the login prefetched. A 403 throws and keeps the drafts. No retries, so a
        // failing list does not hold the save up.
        const bundles = await queryClient.fetchQuery<IBundle[] | IListResponse<IBundle>>({
            queryKey: [BUNDLE_LIST_PATH],
            staleTime: Infinity,
            meta: QUIET_FORBIDDEN.meta,
        });
        const namesByHid = bundleNamesByHid(unwrapList(bundles));
        const contentPath = contentPathOf({ bundle: bundleHid, name: entityName }, (bundle) => bundleNameOf(bundle, namesByHid));
        if (!contentPath) {
            return drafts;
        }

        // limit=1 because only the count is wanted — `length` is a countDocuments, not the page size.
        const content = await Axios.get<{ length?: number }>(
            `${Config.backend_uri}/${contentPath}?limit=1`,
        );
        if ((content.data?.length ?? 0) > 0) {
            return drafts;
        }
        return drafts.filter((draft) => !(draft.kind === 'setDefault' && draft.isNewField));
    } catch {
        return drafts;
    }
}

/**
 * Take the requirement off a field before it is sent.
 *
 * Both places have to learn it: the snapshot is what goes over the wire in a moment, and the store is
 * what the designer keeps showing afterwards — a field saved as optional that still reads "required"
 * in the editor would be the next bug report.
 */
function makeFieldOptional(
    fieldHid: string,
    snap: ChangeStoreSnapshot,
    store: DesignerStoreApi | null,
): void {
    const op = snap.field?.[fieldHid];
    if (op && (op.kind === 'create' || op.kind === 'update') && op.data && typeof op.data === 'object') {
        (op.data as Record<string, unknown>).optional = true;
    }

    const current = store?.getState().fields[fieldHid];
    if (current) {
        store?.setField({ ...current, optional: true } as IField);
    }
}

export interface DesignerSaveRef {
    save: (options?: SaveOptions) => Promise<SaveResult[]>;
    getChanges: () => DesignerChange[];
    /**
     * Current flat field/widget maps of the wrapped DesignerStore, or null
     * when no store wraps this save boundary. The change-set alone is a DIFF
     * — embedded designer hosts (workflow Ask-user-input inline form) need
     * the FULL session state to serialize `{ fields, form, layout, widgets }`
     * into their config blob, so this exposes the store's current maps
     * through the same imperative ref as save/getChanges.
     */
    getStoreState: () => { fields: Record<string, IField>; widgets: Record<string, IFieldWidget> } | null;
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
    const setSaveVersion = useSetAtom(saveVersionAtom);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onSaveRef = useRef(onSave);
    onSaveRef.current = onSave;
    const dryRunRef = useRef(dryRun);
    dryRunRef.current = dryRun;

    // When a <FieldResolverProvider> (DesignerStore) wraps this save
    // boundary, forward field / widget writes into it so the store stays
    // the authoritative source of truth — even inside nested scopes (e.g.
    // FieldStructureModal's own DesignerSave). Reads via `useField` /
    // `useResolvedField` then see the latest value across scopes.
    const store = useFieldResolver();
    const storeRef = useRef(store);
    storeRef.current = store;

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
            setSaveVersion((all) => {
                const { [id]: _drop, ...rest } = all;
                return rest;
            });
        };
    }, [instanceId, setInstances, setSavedSnapshots, setSaveVersion]);

    // Stable api closures: read latest state via setter callback, never via stale closure.
    const pushChange = useCallback(
        (change: DesignerChange) => {
            // Forward field / widget writes to the DesignerStore so the
            // store is the live source of truth. The store handles
            // normalize-on-input (extract embedded sub-refs into the flat
            // map) and re-keying (rotate parent.fields keys on rename).
            const s = storeRef.current;
            if (s) {
                if (change.type === 'field') {
                    if (change.op.kind === 'create') {
                        const data = { ...(change.op.data as IField), _hid: change.op.tempHid };
                        s.setField(data);
                    } else if (change.op.kind === 'update') {
                        const data = { ...(change.op.data as IField), _hid: change.op.hid };
                        s.setField(data);
                    } else {
                        s.deleteField(change.op.hid);
                    }
                } else if (change.type === 'inputWidget' || change.type === 'displayWidget') {
                    // Tag the widget kind explicitly — `change.type` is the
                    // authoritative classification (the chooser knew whether
                    // it was pushing an input or display widget). Without
                    // this tag, `computeDiff` falls back to a shape-based
                    // guess that gets `inputWidget` wrong for display widgets
                    // whose `widgetType` is a hid string (the common loaded
                    // shape), which leaves `configuration.variants[]` /
                    // `configuration.layout` paths un-rewritten on save.
                    const widgetKind = change.type === 'displayWidget' ? 'display' : 'input';
                    if (change.op.kind === 'create') {
                        const data = { ...(change.op.data as IFieldWidget), _hid: change.op.tempHid };
                        s.setWidget(data, widgetKind);
                    } else if (change.op.kind === 'update') {
                        const data = { ...(change.op.data as IFieldWidget), _hid: change.op.hid };
                        s.setWidget(data, widgetKind);
                    } else {
                        s.deleteWidget(change.op.hid);
                    }
                }
            }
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

    /** Retract a single pending op (e.g. when a designer's serialized state
     *  returned to its baseline and the pending update became pointless).
     *  Key is the op's hid (update/delete) or tempHid (create). */
    const removeChange = useCallback(
        (type: ResourceType, key: string) => {
            setInstances((all) => {
                const curr = all[instanceId] ?? {};
                const ops = curr[type];
                if (!ops || !(key in ops)) return all;
                const { [key]: _drop, ...rest } = ops;
                const nextSnap: ChangeStoreSnapshot = { ...curr, [type]: rest };
                const next = { ...all, [instanceId]: nextSnap };
                queueMicrotask(() => onChangeRef.current?.(snapshotToList(nextSnap)));
                return next;
            });
        },
        [instanceId, setInstances],
    );

    const clearChanges = useCallback(() => {
        setInstances((all) => ({ ...all, [instanceId]: {} }));
    }, [instanceId, setInstances]);

    // save() reads snapshot via setter callback and returns results.
    const save = useCallback(async (options?: SaveOptions): Promise<SaveResult[]> => {
        const rawSnap: ChangeStoreSnapshot = await new Promise((resolve) => {
            setInstances((all) => {
                resolve(all[instanceId] ?? {});
                return all;
            });
        });
        // For field / inputWidget / displayWidget, the canonical save
        // plan comes from the DesignerStore diff (current vs baseline) — the
        // store is the single source of truth. Other resource types (form,
        // display, layout, element, slotAssignment) keep using the
        // change-set since they have no store-equivalent yet.
        const snap: ChangeStoreSnapshot = { ...rawSnap };
        const storeDiff = storeRef.current?.getDiff() ?? [];
        if (storeDiff.length > 0) {
            const buckets: Partial<Record<ResourceType, ResourceMap>> = {};
            for (const change of storeDiff) {
                const m = buckets[change.type] ?? {};
                m[keyForOp(change.op)] = change.op;
                buckets[change.type] = m;
            }
            for (const t of ['field', 'inputWidget', 'displayWidget'] as ResourceType[]) {
                snap[t] = buckets[t] ?? {};
            }
        } else {
            for (const t of ['field', 'inputWidget', 'displayWidget'] as ResourceType[]) {
                snap[t] = {};
            }
        }
        const isDry = dryRunRef.current ?? false;
        const tempToReal = new Map<string, string>();
        const results: SaveResult[] = [];
        const onProgress = options?.onProgress;
        const onError = options?.onError;
        let aborted = false;

        // Field data-migration review gate: capture the user's data strategies BEFORE any op is sent.
        // rename/changeType/setDefault on an EXISTING field ride the field PUT (keyed by field hid);
        // removals and the backfill of a NEWLY created field ride the entity PUT. The new field has
        // no hid to key on yet — only a temp one — and its backfill cannot run before the entity
        // links it under a name, which is what that PUT does. Decisions are transmitted per op as
        // `__migration` in sendOp.
        const fieldMigrations = new Map<string, IFieldMigrationDecision[]>();
        const entityMigrations: IFieldMigrationDecision[] = [];
        const allDrafts = storeRef.current?.getMigrationDrafts({ entity: options?.entityName ?? '' }) ?? [];
        const drafts = await withoutEmptyEntityCreates(allDrafts, options);
        if (drafts.length > 0) {
            if (!options?.onMigrationReview) {
                throw new Error('Field changes require data-migration decisions but no review handler is wired.');
            }
            const resolved = await options.onMigrationReview(drafts);
            if (resolved === 'cancel') {
                onProgress?.({ phase: 'aborted', results });
                return results;
            }
            for (const draft of resolved) {
                // "Make the field optional instead" is not a data strategy — it takes the conflict
                // away rather than resolving it, so the records that hold no value are valid as they
                // are. Applied here, before anything is sent: the field simply goes out optional and
                // no data operation is produced at all.
                if (draft.kind === 'setDefault' && draft.strategy === 'optional') {
                    makeFieldOptional(draft._fieldHid, snap, storeRef.current);
                    continue;
                }

                const decision = toDecision(draft);
                if (draft.kind === 'remove' || (draft.kind === 'setDefault' && draft.isNewField)) {
                    entityMigrations.push(decision);
                } else {
                    const existing = fieldMigrations.get(draft._fieldHid) ?? [];
                    existing.push(decision);
                    fieldMigrations.set(draft._fieldHid, existing);
                }
            }
        }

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
                    const result = await sendOp(type, op, tempToReal, isDry, fieldMigrations, entityMigrations);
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
            // Roll the store's baseline forward AND rotate every freshly
            // allocated tempHid to its persisted realHid — both as map keys
            // and inside any embedded references. Without the rotation the
            // next API refetch's `setBaseline` would split current/baseline
            // at those tempHids and produce a phantom update op in the very
            // next `getDiff()`.
            storeRef.current?.commitBaseline(tempToReal);
            // Bump the save-version for this instance. Consumers (e.g. the
            // `<FieldEdit>` form) fold this into a remount-key so their
            // local atoms re-seed from the rotated store on next render —
            // necessary because the WidgetChooser's form atom still
            // holds the pre-save tempHid string otherwise, even though the
            // store now points at the realHid.
            setSaveVersion((all) => ({ ...all, [instanceId]: (all[instanceId] ?? 0) + 1 }));
            // Invalidate the app-wide react-query cache for every committed
            // resource type so other consumers (rendered displays/forms/views
            // outside this designer) refetch the now-updated config without a
            // reload. The backend's EventLog emit keeps the server's
            // resolved-config (Resolver) cache coherent; this keeps the client's
            // fetch cache coherent in the same session.
            if (!isDry) {
                const types = new Set(results.map((r) => r.type));
                for (const t of types) {
                    const ep = ENDPOINTS[t];
                    if (ep) {
                        queryClient.invalidateQueries({
                            predicate: (q) => String(q.queryKey?.[0] ?? '').startsWith(ep),
                        });
                    }
                }
            }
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

    const getStoreState = useCallback(
        () => storeRef.current?.getState() ?? null,
        [],
    );

    useImperativeHandle(
        saveRef,
        () => ({ save, getChanges, getStoreState }),
        [save, getChanges, getStoreState],
    );

    const apiValue = useMemo(
        () => ({ pushChange, removeChange, clearChanges, save, getChanges, getStoreState }),
        [pushChange, removeChange, clearChanges, save, getChanges, getStoreState],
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
    fieldMigrations?: Map<string, IFieldMigrationDecision[]>,
    entityMigrations?: IFieldMigrationDecision[],
): Promise<SaveResult> {
    const endpoint = ENDPOINTS[type];
    // `flattenRefsForWire` collapses embedded `{ _hid, ... }` values at
    // child-collection paths (`fields[]`, `items`, `entity.fields[]`) to
    // their hid string. The persisted shape is reference-only — the
    // sub-resources are persisted separately. In-memory still keeps the
    // embedded shape for rendering; only the wire payload is flattened.
    if (op.kind === 'create') {
        const data = stripHid(flattenRefsForWire(type, rewriteRefs(type, op.data, tempToReal)));
        assertNoUnresolvedTempHids(type, 'POST', endpoint, data, tempToReal, op);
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
        assertNoUnresolvedTempHids(type, 'PUT', `${endpoint}/${realHid}`, data, tempToReal, op);
        // Attach authored data-migration decisions as a side-band control field the API reads
        // before schema.build: field mutations on the field PUT, removals on the entity PUT.
        const migration = type === 'field' ? fieldMigrations?.get(op.hid)
            : type === 'entity' ? (entityMigrations && entityMigrations.length > 0 ? entityMigrations : undefined)
            : undefined;
        const body = migration && migration.length > 0
            ? { ...(data as Record<string, unknown>), __migration: migration }
            : data;
        if (dryRun) {
            // eslint-disable-next-line no-console
            console.log('[DesignerSave dryRun] PUT', `${endpoint}/${realHid}`, { data: body });
            return { type, hid: realHid };
        }
        await Axios.put(`${Config.backend_uri}${endpoint}/${realHid}`, body);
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

/**
 * Save-time invariant: after `rewriteRefs` + `flattenRefsForWire` the wire
 * payload must NOT contain any `__tmp_*` string. Every `__tmp_*` that
 * survives the rewrite is a bug — either:
 *   - the referencing path isn't covered by `REFERENCES` (rewrite never
 *     visited it), or
 *   - the sub-resource create was cancelled / never pushed (no realHid in
 *     `tempToReal`), or
 *   - the create ran (tempHid IS in `tempToReal`) but the rewrite walker
 *     didn't reach this occurrence — usually because the wire shape diverges
 *     from the `REFERENCES` path declaration (e.g. wrapped object, renamed
 *     key, missing recursive flag).
 *
 * Earlier this function silently allowed `__tmp_*` strings that had a
 * realHid mapping in `tempToReal`, on the theory that "the rewriter would
 * have swapped them, so seeing one here is fine." That was backwards — the
 * rewriter is the only thing that produces realHids in the payload, so any
 * `__tmp_*` left over IS a missed rewrite, regardless of whether the create
 * succeeded. Tightening fixes a class of bugs where the wire payload (and
 * the persisted yml) silently received tempHids.
 */
function assertNoUnresolvedTempHids(
    type: ResourceType,
    method: string,
    endpoint: string,
    data: unknown,
    tempToReal: Map<string, string>,
    op: ChangeOp,
): void {
    const orphans: Array<{ path: string; tempHid: string; mapped?: string }> = [];
    const walk = (value: unknown, path: string): void => {
        if (typeof value === 'string') {
            if (value.startsWith('__tmp_')) {
                const mapped = tempToReal.get(value);
                orphans.push({ path, tempHid: value, ...(mapped ? { mapped } : {}) });
            }
            return;
        }
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            for (let i = 0; i < value.length; i++) walk(value[i], `${path}[${i}]`);
            return;
        }
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            walk(v, path ? `${path}.${k}` : k);
        }
    };
    walk(data, '');
    if (orphans.length === 0) return;
    const opHid = op.kind === 'create' ? op.tempHid : op.hid;
    const details = orphans
        .map((o) => o.mapped
            ? `  ${o.path}: ${o.tempHid}  (create ran → ${o.mapped}; rewrite walker did NOT reach this path — check REFERENCES)`
            : `  ${o.path}: ${o.tempHid}  (no mapping — create was cancelled or never pushed)`)
        .join('\n');
    throw new Error(
        `DesignerSave: ${method} ${endpoint} payload still carries unresolved tempHid references after rewrite.\n`
        + `  type: ${type}\n`
        + `  op:   ${op.kind} ${opHid}\n`
        + `  Orphan refs:\n${details}\n\n`
        + `Likely cause: a sub-resource create was cancelled / never pushed, OR the `
        + `referencing path is missing from REFERENCES (see references.ts).`,
    );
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
    removeChange: (type: ResourceType, key: string) => void;
    clearChanges: () => void;
    save: (options?: SaveOptions) => Promise<SaveResult[]>;
    getChanges: () => DesignerChange[];
    getStoreState: DesignerSaveRef['getStoreState'];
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
 * Monotonic counter for the surrounding `<DesignerSave>` instance. Starts
 * at 0 and increments by one after every successful save. Consumers that
 * cache pre-save form-atom state (`<FieldEdit>`, ad-hoc per-placement form
 * scopes, …) fold this number into a remount-key so React tears the stale
 * subtree down and re-seeds atoms from the now-rotated store on the next
 * render. Returns 0 outside a `<DesignerSave>` scope.
 */
export function useSaveVersion(): number {
    const instanceId = useContext(InstanceContext);
    const selector = useMemo(
        () => atom((get): number => {
            if (!instanceId) return 0;
            return get(saveVersionAtom)[instanceId] ?? 0;
        }),
        [instanceId],
    );
    return useAtomValue(selector);
}

/**
 * Reset the simulated-hid counter. Useful in tests for deterministic output.
 */
export function _resetSimHidCounterForTests(): void {
    simHidCounter = 0;
}
