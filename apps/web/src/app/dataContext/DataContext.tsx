import type { IDataContextState, ISchema, IUser, IValues } from 'herp-types';
import React, { useCallback, useEffect, useRef } from 'react';
import { createContainer, getUntrackedObject } from 'react-tracked';
import produce from 'immer';
import { useUserState } from '../../components/user/UserContext';
import { untrackDeep } from '../../utils/helper';
import { useSharedDocument } from '../../utils/useSharedDocument';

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
    Provider: DataContextProvider,
    useTrackedState,
    useUpdate,
} = createContainer<
    IDataContextState,
    (action: Actions) => any,
    {
        root?: boolean;
        shared?: boolean;
        initialData?: IDataContextState["data"];
        contextName: string;
    }
    >((props) => {
    const {user} = useUserState();
    const transferId = useRef(generateToken());

    let initialState: IDataContextState & { shared?: boolean } = {
        _hid: transferId.current,
        owner: untrackDeep(user),
        data: props.initialData ? props.initialData : {},
        root: props.root ? true : false,
        shared: props.shared ? true : false,
    };

    const [state, rawDispatch] = React.useReducer(reducer, initialState);

    // SharedDocument sync
    const { document: syncedDocument, updateDocument } = useSharedDocument<IDataContextState>({
        namespace: `/context/${props.contextName}`,
        defaultDocument: initialState,
    });

    // Wrapper dispatch: local actions also push to server via updateDocument
    const dispatch = useCallback((action: Actions) => {
        rawDispatch(action);

        // Push data changes to server (skip server-originated SET_CONTEXT_DATA)
        if (action.type !== "SET_CONTEXT_DATA" && action.type !== "OWNER") {
            updateDocument((doc) => {
                const newState = reducer(structuredClone(doc) as IDataContextState, action);
                doc.data = newState.data;
            });
        }
    }, [updateDocument]);

    useEffect(() => {
        dispatch({type: "OWNER", owner: user});
    }, [user]);

    // Server → Client: apply server document changes to local state
    useEffect(() => {
        if (!syncedDocument?.data) return;
        rawDispatch({
            type: "SET_CONTEXT_DATA",
            data: syncedDocument.data,
        });
    }, [syncedDocument]);

    return [state, dispatch];
});


// Custom data hook
const useDataContextById = <T extends IValues>(id: string) => {
    const data = useTrackedState();
    if (data.data[id]) {
        return data.data[id].values as T;
    }
}

const useDataContextSchemaById = (id: string): ISchema | undefined => {
    const data = useTrackedState();
    return data.data?.[id]?.schema;
}

// Custom dispatch hook
const useSetContext = <T extends Partial<IValues>>(contextId: string): [(values: T, schema: ISchema) => void, (values: T) => void, (schema: ISchema) => void] => { 
    const dispatch = useUpdate();

    const setContext = (values: T, schema: ISchema) => {
        const untracked = getUntrackedObject(values);
        const untrackedSchema = getUntrackedObject(schema);
        dispatch({
            values: untracked ? {...untracked, _hid: untracked._hid ? untracked._hid : "" } : {...values, _hid: values._hid ? values._hid : ""}, // Try to keep the _hid when available, else make it empty to fit IValues
            schema: untrackedSchema ? untrackedSchema : schema,
            type: "SET_CONTEXT",
            key: contextId
        });
    }

    const setValues = (values: T) => {
        const untracked = getUntrackedObject(values);
        dispatch({
            values: untracked ? {...untracked, _hid: untracked._hid ? untracked._hid : "" } : {...values, _hid: values._hid ? values._hid : ""}, // Try to keep the _hid when available, else make it empty to fit IValues
            type: "SET_CONTEXT_VALUES",
            key: contextId
        });
    }
    const setSchema = (schema: ISchema) => {
        const untrackedSchema = getUntrackedObject(schema);
        dispatch({
            schema: untrackedSchema ? untrackedSchema : {},
            type: "SET_CONTEXT_SCHEMA",
            key: contextId
        });
    }
    
    return [setContext, setValues, setSchema];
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