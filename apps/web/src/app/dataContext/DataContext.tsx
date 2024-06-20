import React, { useCallback, useContext, useEffect, useRef } from 'react';
import { createContainer, getUntrackedObject } from 'react-tracked';
import produce from 'immer';
import { IDataContextState } from './IDataContext';
import { IValues } from '../IApp';
import { useWebSocket } from '../../utils/useWebSocket';
import { isEqual } from 'lodash';
import { ISchema } from '../../components/fields/ISchema';
import {IUser} from 'herp-types/src/dataTypes';
import { useUserState } from '../../components/user/UserContext';
import { untrackDeep } from '../../utils/helper';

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
        switch (action.type) {
            case "OWNER":
                draft.owner = action.owner;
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
                delete draft.data[action.contextId];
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
        // Prop Types here
        root?: boolean;
        initialData?: IDataContextState["data"];
    }
>((props) => {
    const {user} = useUserState();
    const transferId = useRef(generateToken());
    const didInit = useRef(false);
    const requestContextId = useWebSocket<{transferId: string; root?:boolean;}>(() => {}, "create", "/context");
    let initialState: IDataContextState = {
        _hid: transferId.current,
        owner: untrackDeep(user),
        data: props.initialData ? props.initialData : {},
        root: props.root ? true : false,
    };

    const [state, dispatch] = React.useReducer(reducer, initialState);
    const updateContextToBackend = useWebSocket<{contextId: string, data: IDataContextState["data"]}>((newContext) => {
        if (state._hid !== newContext.contextId) return;
        if (isEqual(newContext.data, state.data)) return;
        
        dispatch({
            data: newContext.data,
            type: "SET_CONTEXT_DATA",
        });
    }, "update", "/context");

    useEffect(() => {
        dispatch({type: "OWNER", owner: user});
    }, [user]);

    
    // Request ContextId on component mount
    useEffect(() => {
        if (!didInit.current) {
            didInit.current = true;
            requestContextId({transferId: transferId.current, root: initialState.root});
        }
    }, [requestContextId, initialState.root]);
    
    // When contextId responses then set the contextID to the state
    useWebSocket<{transferId: string, contextId: string, data?: IDataContextState["data"]}>((createdContext) => {
        if (createdContext.transferId === transferId.current) {
            console.log("Got Context ID from transfere id", createdContext.contextId);
            dispatch({type: "SET_CONTEXT_ID", transferId: transferId.current, contextId: createdContext.contextId, data: createdContext.data});
        }
    }, "created", "/context");


    // Send new state to Backend when changed
    useEffect(() => {
        if (!state) return;
        updateContextToBackend({contextId: state._hid.toString(), data: state.data });
    }, [state, updateContextToBackend]);

    return [state, dispatch];
});


// Custom data hook
const useDataContextById = <T extends IValues>(id: string) => {
    const data = useTrackedState();
    if (data.data[id]) {
        return data.data[id].values as T;
    }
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
    useUpdate as useDataContentDispatch,
    DataContextProvider,
    useSetContext as useDataContextSet,
    useClearContext as useDataContextClear,
}