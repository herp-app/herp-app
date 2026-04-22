import type { IDataContextState, ISchema, IUser, IValues } from 'herp-types';
import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { createContainer, getUntrackedObject } from 'react-tracked';
import produce from 'immer';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../components/user/UserContext';
import { untrackDeep } from '../../utils/helper';
import { useSharedDocument } from '../../utils/useSharedDocument';

// Parent context for hierarchical DataContextProvider nesting.
// Child providers with parent={true} fall back to the parent's data when a key is not found locally.
const DataContextParentContext = React.createContext<IDataContextState | null>(null);

function generateToken(n: number = 32): string {
    var chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var token = '';
    for(var i = 0; i < n; i++) {
        token += chars[Math.floor(Math.random() * chars.length)];
    }
    return token;
}


type Actions = {
    type: "OWNER";
    owner: IUser;
} | {
    type: "CLEAR_CONTEXT";
    contextId: string
} | {
    type: "SET_CONTEXT_ID";
    contextId: string;
    transferId: string;
    data?: IDataContextState["data"];
} | {
    type: "SET_CONTEXT";
    key: string;
    schema: ISchema;
    values: IValues;
} | {
    type: "SET_CONTEXT_SCHEMA";
    key: string;
    schema: ISchema;
} | {
    type: "SET_CONTEXT_VALUES";
    key: string;
    values: IValues;
} | {
    type: "SET_CONTEXT_DATA";
    data: IDataContextState["data"];
};


const reducer = (state: IDataContextState , action: Actions) => {
    const newState = produce(state, (draft) => {
        if (!draft.data) {
            draft.data = {};
        }

        switch (action.type) {
            case "OWNER":
                // draft.owner = action.owner;
                break;
            
            case "SET_CONTEXT_ID":
                // This one sets the contextId responded by the backend to keep up communication. TransferId is just a temporary token for handshake.
                if (draft._hid === action.transferId) {
                    draft._hid = action.contextId;
                    draft.data = action.data ? {...draft.data, ...action.data} : draft.data;
                }
                break;
            
            case "SET_CONTEXT":
                draft.data[action.key] = {
                    values: action.values,
                    schema: action.schema,
                }
                break;

            case "SET_CONTEXT_VALUES":
                if (draft.data[action.key] !== undefined) {
                    draft.data[action.key].values = action.values;
                } else {
                    draft.data[action.key] = {values: action.values, schema: {} }
                }
                break;

            case "SET_CONTEXT_SCHEMA":
                draft.data[action.key].schema = action.schema;
                break;
            
            case "SET_CONTEXT_DATA":
                draft.data = action.data;
                break;
    
            case "CLEAR_CONTEXT": {
                if (draft.data[action.contextId]) {
                    delete draft.data[action.contextId];
                }
                break;
            }
        }
    });

    return newState;
};

// The State container
const {
    Provider: DataContextProviderInner,
    useTrackedState,
    useUpdate,
} = createContainer<
    IDataContextState,
    (action: Actions) => any,
    {
        root?: boolean;
        shared?: boolean;
        parent?: boolean;
        initialData?: IDataContextState["data"];
        contextName: string;
    }
    >((props) => {
    const user = useAtomValue(userAtom);
    const transferId = useRef(generateToken());
    const shouldSync = props.root || props.shared;

    let initialState: IDataContextState & { shared?: boolean } = {
        _hid: transferId.current,
        owner: untrackDeep(user),
        data: props.initialData ? props.initialData : {},
        root: props.root ? true : false,
        shared: props.shared ? true : false,
    };

    const [state, rawDispatch] = React.useReducer(reducer, initialState);

    // SharedDocument sync — only for root/shared providers
    const { document: syncedDocument, updateDocument } = useSharedDocument<IDataContextState>({
        namespace: shouldSync ? `/context/${props.contextName}` : undefined,
        defaultDocument: shouldSync ? initialState : undefined,
    });

    // Wrapper dispatch: local actions also push to server via updateDocument
    const dispatch = useCallback((action: Actions) => {
        rawDispatch(action);

        // Push data changes to server (skip server-originated SET_CONTEXT_DATA)
        if (shouldSync && action.type !== "SET_CONTEXT_DATA" && action.type !== "OWNER") {
            updateDocument((doc) => {
                const newState = reducer(structuredClone(doc) as IDataContextState, action);
                doc.data = newState.data;
            });
        }
    }, [updateDocument, shouldSync]);

    useEffect(() => {
        dispatch({type: "OWNER", owner: user});
    }, [user]);

    // Server → Client: apply server document changes to local state
    useEffect(() => {
        if (!shouldSync || !syncedDocument?.data) return;
        rawDispatch({
            type: "SET_CONTEXT_DATA",
            data: syncedDocument.data,
        });
    }, [syncedDocument, shouldSync]);

    return [state, dispatch];
});


// Wrapper provider that exposes state to children via DataContextParentContext
function DataContextProvider(props: {
    root?: boolean;
    shared?: boolean;
    parent?: boolean;
    initialData?: IDataContextState["data"];
    contextName: string;
    children: React.ReactNode;
}) {
    return (
        <DataContextProviderInner {...props}>
            <DataContextParentBridge>
                {props.children}
            </DataContextParentBridge>
        </DataContextProviderInner>
    );
}

// Bridge that reads current state and provides it as parent to nested providers
function DataContextParentBridge({ children }: { children: React.ReactNode }) {
    const state = useTrackedState();
    return (
        <DataContextParentContext.Provider value={state}>
            {children}
        </DataContextParentContext.Provider>
    );
}

// Custom data hook with parent fallback
const useDataContextById = <T extends IValues>(id: string) => {
    const data = useTrackedState();
    const parentData = useContext(DataContextParentContext);
    if (data.data[id]) {
        return data.data[id].values as T;
    }
    // Fallback to parent context
    if (parentData?.data[id]) {
        return parentData.data[id].values as T;
    }
}

const useDataContextSchemaById = (id: string): ISchema | undefined => {
    const data = useTrackedState();
    const parentData = useContext(DataContextParentContext);
    if (data.data?.[id]?.schema) {
        return data.data[id].schema;
    }
    // Fallback to parent context
    return parentData?.data?.[id]?.schema;
}

// Custom dispatch hook
const useSetContext = <T extends Partial<IValues>>(contextId: string): [(values: T, schema: ISchema) => void, (values: T) => void, (schema: ISchema) => void] => {
    const dispatch = useUpdate();

    const setContext = useCallback((values: T, schema: ISchema) => {
        const untracked = getUntrackedObject(values);
        const untrackedSchema = getUntrackedObject(schema);
        dispatch({
            values: untracked ? {...untracked, _hid: untracked._hid ? untracked._hid : "" } : {...values, _hid: values._hid ? values._hid : ""}, // Try to keep the _hid when available, else make it empty to fit IValues
            schema: untrackedSchema ? untrackedSchema : schema,
            type: "SET_CONTEXT",
            key: contextId
        });
    }, [dispatch, contextId]);

    const setValues = useCallback((values: T) => {
        const untracked = getUntrackedObject(values);
        dispatch({
            values: untracked ? {...untracked, _hid: untracked._hid ? untracked._hid : "" } : {...values, _hid: values._hid ? values._hid : ""}, // Try to keep the _hid when available, else make it empty to fit IValues
            type: "SET_CONTEXT_VALUES",
            key: contextId
        });
    }, [dispatch, contextId]);

    const setSchema = useCallback((schema: ISchema) => {
        const untrackedSchema = getUntrackedObject(schema);
        dispatch({
            schema: untrackedSchema ? untrackedSchema : {},
            type: "SET_CONTEXT_SCHEMA",
            key: contextId
        });
    }, [dispatch, contextId]);

    return useMemo(() => [setContext, setValues, setSchema], [setContext, setValues, setSchema]);
};

// custom acton hook
const useClearContext = (contextId: string) => { 
    const dispatch = useUpdate() ;

    return useCallback(() => {
        dispatch({type: "CLEAR_CONTEXT", contextId});
    }, [dispatch, contextId]);
};

export {
    useTrackedState as useDataContext,
    useDataContextById,
    useDataContextSchemaById,
    useUpdate as useDataContentDispatch,
    DataContextProvider,
    useSetContext as useDataContextSet,
    useClearContext as useDataContextClear,
}