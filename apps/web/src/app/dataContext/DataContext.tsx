import type { IDataContextState, ISchema, IUser, IValues } from 'herp-types';
import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { getContract, withContextAliases } from 'herp-context';
import { atom, useAtomValue, useSetAtom, useStore } from 'jotai';
import isEqual from 'lodash/isEqual';
import { userAtom } from '../../components/user/UserContext';
import { useSharedDocument } from '../../utils/useSharedDocument';
import { isChannelKey } from './channelKey';

/**
 * @file DataContext: a chain of scoped key/value data instances (root, tab, form, record) that
 * pills and expressions read through `{{context(...)}}`. Only root and shared providers sync their
 * document over `/context/<name>`; every other provider stays local and opens no socket. Keys
 * whose contract is `synced: false` (e.g. `currentUser`, `currentTenant`) are client-owned: they
 * never reach the shared document and survive every document the server sends. The same goes for
 * a widget channel (`channel:` keys, see contextChannel.ts).
 * Every reader of the chain sees a scope with its context aliases (`withContextAliases`, e.g.
 * `contentValues` served from `formValues` in a form scope). The alias is only read, it is never
 * written into a scope, so it never syncs.
 */

// ===== Types =====

interface IDataContextInstance {
    _hid: string;
    owner: IUser;
    root: boolean;
    data: Record<string, { values: IValues; schema: ISchema }>;
}

// ===== Global registry of all DataContext instances =====
// Keyed by instance ID. Each instance holds its own data/schema map.
// Scoping per tab/form is done via the DataContextChainContext below.

const dataContextInstancesAtom = atom<Record<string, IDataContextInstance>>({});
dataContextInstancesAtom.debugLabel = 'DataContext:instances';

// ===== React Context for the active instance chain =====
// Array of instance IDs from innermost to outermost (e.g., ['tab-123', 'root']).
// Hooks walk the chain from innermost to find the first match -> parent fallback.

const DataContextChainContext = React.createContext<string[]>([]);

// ===== Token generator (for backend handshake transferIds) =====

function generateToken(n: number = 32): string {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let token = '';
    for (let i = 0; i < n; i++) {
        token += chars[Math.floor(Math.random() * chars.length)];
    }
    return token;
}

/** Whether a key stays in the browser: its contract says `synced: false`, or it is a widget
 *  channel (see contextChannel.ts). */
function isClientOwned(key: string): boolean {
    return getContract(key)?.synced === false || isChannelKey(key);
}

/** The part of a context's data that replicates to the shared document: every key except the
 *  client-owned ones. */
function syncableData(data: IDataContextInstance['data']): IDataContextInstance['data'] {
    return Object.fromEntries(Object.entries(data).filter(([key]) => !isClientOwned(key)));
}

// ===== Internal action atoms (write-only, take instanceId via args) =====

const setContextValuesInternalAtom = atom(null, (get, set, p: { instanceId: string; key: string; values: IValues }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance) return;
    const existing = instance.data[p.key];
    // No-op when the values are unchanged. Publishers (Form/Display) re-run their
    // publish effect with a fresh object reference on every render even when the
    // content is identical; without this guard each call rebuilds the instances
    // atom, re-rendering every context consumer and — if a consumer re-renders the
    // publisher — looping forever. Idempotent writes break that cycle.
    if (existing && isEqual(existing.values, p.values)) return;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: {
            ...instance,
            data: {
                ...instance.data,
                [p.key]: { values: p.values, schema: existing?.schema ?? {} },
            },
        },
    });
});

const setContextInternalAtom = atom(null, (get, set, p: { instanceId: string; key: string; values: IValues; schema: ISchema }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance) return;
    const existing = instance.data[p.key];
    // Idempotent: skip when both values and schema are unchanged (see the values
    // setter above — guards against publish-on-every-render churn loops).
    if (existing && isEqual(existing.values, p.values) && isEqual(existing.schema, p.schema)) return;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: {
            ...instance,
            data: {
                ...instance.data,
                [p.key]: { values: p.values, schema: p.schema },
            },
        },
    });
});

const setContextSchemaInternalAtom = atom(null, (get, set, p: { instanceId: string; key: string; schema: ISchema }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance || !instance.data[p.key]) return;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: {
            ...instance,
            data: {
                ...instance.data,
                [p.key]: { ...instance.data[p.key], schema: p.schema },
            },
        },
    });
});

const clearContextInternalAtom = atom(null, (get, set, p: { instanceId: string; key: string }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance || !instance.data[p.key]) return;
    const { [p.key]: _, ...rest } = instance.data;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: { ...instance, data: rest },
    });
});

const setInstanceDataInternalAtom = atom(null, (get, set, p: { instanceId: string; data: IDataContextInstance['data'] }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    if (!instance) return;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: { ...instance, data: p.data },
    });
});

const setInstanceHidInternalAtom = atom(null, (get, set, p: { instanceId: string; hid: string; transferId: string; data?: IDataContextInstance['data'] }) => {
    const all = get(dataContextInstancesAtom);
    const instance = all[p.instanceId];
    // Only apply backend-assigned ID if our transferId matches current _hid
    if (!instance || instance._hid !== p.transferId) return;
    set(dataContextInstancesAtom, {
        ...all,
        [p.instanceId]: {
            ...instance,
            _hid: p.hid,
            data: p.data ? { ...instance.data, ...p.data } : instance.data,
        },
    });
});

// ===== Reading the chain =====

type InstanceData = IDataContextInstance['data'];

/** The data of one scope as every reader sees it: with its context aliases (see
 *  `ContextContract.fallbackKeys`). Only a read, the scope itself never holds the alias. */
function readableData<D>(instance: { data: Record<string, D> } | undefined): Record<string, D> | undefined {
    return instance ? withContextAliases(instance.data) : undefined;
}

/** Merges the data of the scopes of `chain` (innermost first) from the outermost to the
 *  innermost, so an inner key wins over the same key of a parent. Each scope brings its context
 *  aliases, so an inner scope also wins over an alias of a parent. */
function mergeChainData(chain: string[], instances: Record<string, IDataContextInstance | undefined>): InstanceData {
    let data: InstanceData = {};
    for (let i = chain.length - 1; i >= 0; i--) {
        const own = readableData(instances[chain[i]]);
        if (own) data = { ...data, ...own };
    }
    return data;
}

// ===== Read hooks =====

/** Returns the ID of the innermost DataContext instance in the chain. */
function useActiveInstanceId(): string | null {
    const chain = useContext(DataContextChainContext);
    return chain[0] ?? null;
}

/** Read values for a specific key. Walks the chain from innermost to outermost.
 *  Uses a derived atom so consumers re-render only when the specific value changes,
 *  not on every change to any instance in the atom. */
const useDataContextById = <T extends IValues>(id: string): T | undefined => {
    const chain = useContext(DataContextChainContext);
    const valueAtom = useMemo(() => atom((get): T | undefined => {
        const instances = get(dataContextInstancesAtom);
        for (const instanceId of chain) {
            const data = readableData(instances[instanceId]);
            if (data?.[id]) {
                return data[id].values as T;
            }
        }
        return undefined;
    }), [chain, id]);
    return useAtomValue(valueAtom);
};

/** Read values for a key from the OWN (innermost) instance only — no parent
 *  fallback. Use when a key must not leak in from an outer scope: e.g. a
 *  create-form must not adopt a `contentId` that an unrelated navigation
 *  published at the root or in another pane's scope. */
const useOwnDataContextById = <T extends IValues>(id: string): T | undefined => {
    const instanceId = useActiveInstanceId();
    const valueAtom = useMemo(() => atom((get): T | undefined => {
        if (!instanceId) return undefined;
        const data = readableData(get(dataContextInstancesAtom)[instanceId]);
        return data?.[id]?.values as T | undefined;
    }), [instanceId, id]);
    return useAtomValue(valueAtom);
};

/** Read schema for a specific key. Walks the chain for parent fallback. */
const useDataContextSchemaById = (id: string): ISchema | undefined => {
    const chain = useContext(DataContextChainContext);
    const schemaAtom = useMemo(() => atom((get): ISchema | undefined => {
        const instances = get(dataContextInstancesAtom);
        for (const instanceId of chain) {
            const data = readableData(instances[instanceId]);
            if (data?.[id]?.schema) {
                return data[id].schema;
            }
        }
        return undefined;
    }), [chain, id]);
    return useAtomValue(schemaAtom);
};

/** Read the innermost DataContext state (full IDataContextState shape). */
const useDataContext = (): IDataContextState => {
    const instanceId = useActiveInstanceId();
    const stateAtom = useMemo(() => atom((get): IDataContextState => {
        if (!instanceId) return { _hid: '', owner: {} as IUser, root: false, data: {} };
        const instance = get(dataContextInstancesAtom)[instanceId];
        if (!instance) return { _hid: '', owner: {} as IUser, root: false, data: {} };
        return instance;
    }), [instanceId]);
    return useAtomValue(stateAtom);
};

/** The merged state of a caller that does not listen (useMergedDataContext with `enabled` false). */
const EMPTY_MERGED_STATE: IDataContextState = { _hid: '', owner: {} as IUser, root: false, data: {} };

/** Merge every instance's `data` along the chain (outermost → innermost, so an
 *  inner key wins over the same key in a parent). Lets consumers see keys from
 *  parent scopes — e.g. a global `currentUser` published at the root stays
 *  visible inside a nested form/display/designer scope. Each scope brings its
 *  context aliases (see mergeChainData). With `enabled` false it gives an empty
 *  state and does not listen to the context at all, so a caller that needs it
 *  only sometimes does not render again on every change (typing in a form). */
const useMergedDataContext = (enabled: boolean = true): IDataContextState => {
    const chain = useContext(DataContextChainContext);
    const stateAtom = useMemo(() => atom((get): IDataContextState => {
        if (!enabled) return EMPTY_MERGED_STATE;
        const instances = get(dataContextInstancesAtom);
        const data = mergeChainData(chain, instances);
        let _hid = ''; let owner = {} as IUser; let root = false;
        // The innermost existing instance names the merged state.
        for (let i = chain.length - 1; i >= 0; i--) {
            const inst = instances[chain[i]];
            if (!inst) continue;
            _hid = inst._hid; owner = inst.owner; root = inst.root;
        }
        return { _hid, owner, root, data };
    }), [chain, enabled]);
    return useAtomValue(stateAtom);
};

/** Read only the _hid of the innermost DataContext.
 *  Use this when you only need the context ID (e.g. useContent, useConfiguration). */
const useDataContextHid = (): string => {
    const instanceId = useActiveInstanceId();
    const hidAtom = useMemo(() => atom((get) => {
        if (!instanceId) return '';
        return get(dataContextInstancesAtom)[instanceId]?._hid ?? '';
    }), [instanceId]);
    return useAtomValue(hidAtom);
};

// ===== Dispatch hooks (compatible API for consumers) =====

/** Returns [setContext, setValues, setSchema] for a specific key in the active instance. */
const useDataContextSet = <T extends Partial<IValues>>(
    contextId: string
): [(values: T, schema: ISchema) => void, (values: T) => void, (schema: ISchema) => void] => {
    const instanceId = useActiveInstanceId();
    const setContext = useSetAtom(setContextInternalAtom);
    const setValues = useSetAtom(setContextValuesInternalAtom);
    const setSchema = useSetAtom(setContextSchemaInternalAtom);

    const setContextFn = useCallback((values: T, schema: ISchema) => {
        if (!instanceId) return;
        setContext({
            instanceId,
            key: contextId,
            values: { ...values, _hid: values._hid ?? '' },
            schema,
        });
    }, [instanceId, setContext, contextId]);

    const setValuesFn = useCallback((values: T) => {
        if (!instanceId) return;
        setValues({
            instanceId,
            key: contextId,
            values: { ...values, _hid: values._hid ?? '' },
        });
    }, [instanceId, setValues, contextId]);

    const setSchemaFn = useCallback((schema: ISchema) => {
        if (!instanceId) return;
        setSchema({ instanceId, key: contextId, schema });
    }, [instanceId, setSchema, contextId]);

    return useMemo(() => [setContextFn, setValuesFn, setSchemaFn], [setContextFn, setValuesFn, setSchemaFn]);
};

/** Returns a callback to clear a specific key from the active instance. */
const useDataContextClear = (contextId: string) => {
    const instanceId = useActiveInstanceId();
    const clearContext = useSetAtom(clearContextInternalAtom);
    return useCallback(() => {
        if (!instanceId) return;
        clearContext({ instanceId, key: contextId });
    }, [instanceId, clearContext, contextId]);
};

/** Legacy dispatch hook for generic action-based consumers (WorkflowDesigner etc.).
 *  Prefer the specific hooks (useDataContextSet / useDataContextClear) in new code. */
const useDataContentDispatch = () => {
    const instanceId = useActiveInstanceId();
    const setContext = useSetAtom(setContextInternalAtom);
    const setValues = useSetAtom(setContextValuesInternalAtom);
    const setSchema = useSetAtom(setContextSchemaInternalAtom);
    const clearContext = useSetAtom(clearContextInternalAtom);
    const setInstanceData = useSetAtom(setInstanceDataInternalAtom);
    const setInstanceHid = useSetAtom(setInstanceHidInternalAtom);

    return useCallback((action: { type: string; [key: string]: any }) => {
        if (!instanceId) return;
        switch (action.type) {
            case 'SET_CONTEXT':
                setContext({ instanceId, key: action.key, values: action.values, schema: action.schema });
                break;
            case 'SET_CONTEXT_VALUES':
                setValues({ instanceId, key: action.key, values: action.values });
                break;
            case 'SET_CONTEXT_SCHEMA':
                setSchema({ instanceId, key: action.key, schema: action.schema });
                break;
            case 'CLEAR_CONTEXT':
                clearContext({ instanceId, key: action.contextId });
                break;
            case 'SET_CONTEXT_ID':
                setInstanceHid({ instanceId, hid: action.contextId, transferId: action.transferId, data: action.data });
                break;
            case 'SET_CONTEXT_DATA':
                setInstanceData({ instanceId, data: action.data });
                break;
        }
    }, [instanceId, setContext, setValues, setSchema, clearContext, setInstanceData, setInstanceHid]);
};

// ===== Provider =====

let instanceCounter = 0;

interface DataContextProviderProps {
    root?: boolean;
    shared?: boolean;
    parent?: boolean;
    initialData?: IDataContextInstance['data'];
    contextName: string;
    children: React.ReactNode;
}

function DataContextProvider(props: DataContextProviderProps) {
    // Stable instance ID for the lifetime of this provider
    const instanceId = useMemo(() => `dc-${props.contextName}-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
    const parentChain = useContext(DataContextChainContext);
    const chain = useMemo(() => [instanceId, ...parentChain], [instanceId, parentChain]);

    return (
        <DataContextChainContext.Provider value={chain}>
            <DataContextInit instanceId={instanceId} {...props}>
                {props.children}
            </DataContextInit>
        </DataContextChainContext.Provider>
    );
}

function DataContextInit(props: DataContextProviderProps & { instanceId: string }) {
    const user = useAtomValue(userAtom);
    const transferId = useRef(generateToken());
    const shouldSync = props.root || props.shared;
    const setInstances = useSetAtom(dataContextInstancesAtom);
    const setInstanceData = useSetAtom(setInstanceDataInternalAtom);

    // Initialize synchronously on first render (BEFORE children render).
    // Doing this in useEffect would leave the instance empty during the first render,
    // causing useDataContextById to walk the chain and read from parent/root -- which
    // would return stale data that doesn't belong to this instance yet.
    const initializedRef = useRef(false);
    if (!initializedRef.current) {
        initializedRef.current = true;
        setInstances((all) => ({
            ...all,
            [props.instanceId]: {
                _hid: transferId.current,
                owner: user,
                root: props.root ?? false,
                data: props.initialData ?? {},
            },
        }));
    }

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            setInstances((all) => {
                const { [props.instanceId]: _, ...rest } = all;
                return rest;
            });
        };
    }, [props.instanceId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Keep owner in sync with current user
    useEffect(() => {
        setInstances((all) => {
            const instance = all[props.instanceId];
            if (!instance || instance.owner === user) return all;
            return { ...all, [props.instanceId]: { ...instance, owner: user } };
        });
    }, [user, props.instanceId, setInstances]);

    // SharedDocument sync — only for root/shared providers. A non-synced provider opens no
    // socket at all (an undefined namespace would otherwise fall back to the default "/" socket).
    // The default document (the room's seed) holds only the syncable initial data: seeded with
    // client-owned keys, the first local push would be a patch removing them again — sent right
    // at start-up, before the server joined the room, where it is dropped.
    const defaultData = useMemo(() => syncableData(props.initialData ?? {}), [props.initialData]);
    const { document: syncedDocument, updateDocument } = useSharedDocument<IDataContextState>({
        enabled: Boolean(shouldSync),
        namespace: shouldSync ? `/context/${props.contextName}` : undefined,
        defaultDocument: shouldSync ? {
            _hid: transferId.current,
            owner: user,
            data: defaultData,
            root: props.root ?? false,
        } : undefined,
    });

    // Ref to track last server-applied data to prevent echo back to server
    const lastServerDataRef = useRef<IDataContextInstance['data'] | null>(null);

    // Local → Server: push local data changes to server
    const instanceDataAtom = useMemo(
        () => atom((get) => get(dataContextInstancesAtom)[props.instanceId]?.data),
        [props.instanceId]
    );
    const instanceData = useAtomValue(instanceDataAtom);

    // The live store — the server→client effect must read the CURRENT local data,
    // not a render mirror: a publisher's write is in the store immediately, while
    // the provider's re-render happens later. Reading a mirror made a fresh
    // publish invisible and the arriving document deleted it again.
    const store = useStore();

    // Server → Client: apply server document changes to local instance.
    // Keys whose contract says their values do NOT replicate (`synced: false`,
    // e.g. `currentUser`, `currentTenant`) are client-owned — an arriving shared
    // document must never delete them. Without this, a publisher that just wrote
    // such a key loses it the moment a document that predates the write lands
    // (the start-up `document-init`, a `sync-2`), and every expression
    // referencing it resolves to its fallback. Publishers write once per value,
    // so nothing would restore it.
    useEffect(() => {
        if (!shouldSync || !syncedDocument?.data) return;
        if (syncedDocument.data === lastServerDataRef.current) return;

        const local = store.get(instanceDataAtom) ?? {};
        const clientOwned = Object.fromEntries(
            Object.entries(local).filter(([key]) =>
                isClientOwned(key) && !(key in syncedDocument.data),
            ),
        );

        const nextData = Object.keys(clientOwned).length > 0
            ? { ...syncedDocument.data, ...clientOwned }
            : syncedDocument.data;

        // Guard the local→server push against echoing this very apply back.
        lastServerDataRef.current = nextData;
        setInstanceData({ instanceId: props.instanceId, data: nextData });
    }, [syncedDocument, shouldSync, props.instanceId, setInstanceData, store, instanceDataAtom]);

    useEffect(() => {
        if (!shouldSync || !updateDocument || !instanceData) return;
        // Skip if this change originated from server
        if (instanceData === lastServerDataRef.current) return;
        // Client-owned keys (contract `synced: false`, e.g. `currentUser`,
        // `currentTenant`) must never reach the shared document: their contract
        // says the backend never receives them, and once uploaded they exist in
        // the server copy — so the preservation guard above
        // (`!(key in syncedDocument.data)`) stops firing and a stale arriving
        // document rewinds a fresh publish (e.g. a just-switched tenant).
        // Filtering keeps them local-only, which keeps the guard protecting them
        // forever — also against an upload the server dropped (a patch sent
        // before it joined the room).
        const next = syncableData(instanceData);
        updateDocument((doc) => {
            doc.data = next;
        });
    }, [instanceData, shouldSync, updateDocument]);

    return <>{props.children}</>;
}

export {
    mergeChainData,
    readableData,
    syncableData,
    useDataContext,
    useMergedDataContext,
    useDataContextHid,
    useDataContextById,
    useOwnDataContextById,
    useDataContextSchemaById,
    useDataContentDispatch,
    DataContextProvider,
    useDataContextSet,
    useDataContextClear,
    dataContextInstancesAtom,
    DataContextChainContext,
}
