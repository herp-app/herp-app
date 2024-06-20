import { useCallback, useEffect, useRef } from 'react';
import * as Y from 'yjs'
import { SocketIOProvider } from 'y-socket.io'
import { Binder, bind } from 'immer-yjs'
import Config from '../Config';
import {useSyncExternalStore} from 'react';
import { useUserState } from '../components/user/UserContext';
import { type Awareness } from "y-protocols/awareness";
import { IUser } from 'herp-types/src/dataTypes';
import { useRefreshToken } from '../components/user/Login';

interface IDefaultAwarenessItem {
    user: IUser;
}

interface IUseStateBackendSyncOptions<State, AwarenessItem> {
    initialState?: State;
    onChange?: (state: State) => void;
    onRemoteChange?: (state: State) => void;
    onAwarenessChange?: (state: AwarenessItem[]) => void;
}

const connectionStore: Map<string, {
    wsProvider: SocketIOProvider, 
    awareness: Awareness, 
    binder: Binder<{[member: string]: {};}>, 
    doc: Y.Doc,
}> = new Map();

const getConnection = <
    State extends {[member: string]: {};}, 
    AwarenessItem
>(
    authToken: string, 
    room: string,
    options?: IUseStateBackendSyncOptions<State, AwarenessItem>
) => {

    const data = connectionStore.get(room);
    if (data) {
        return {
            ...data,
            binder: data?.binder as Binder<State>,
        }
    }

    const doc: Y.Doc = new Y.Doc();

    // Hook and fire custom listener for onRemoteChange.
    doc.on("afterTransaction", (transaction: Y.Transaction, ndoc: Y.Doc) => {
        if (!transaction.local) {
            setTimeout(() => {
                if (options?.onRemoteChange) {
                    options.onRemoteChange(ndoc.getMap("data").toJSON() as State);
                }
            }, 10);
        }
    });

    // set initial data to yjs doc
    if (options?.initialState) {
        for (const [key, value] of Object.entries(options.initialState)) {
            doc.getMap("data").set(key, value);
        }
    }

    const binder = bind<State>(doc.getMap('data'));

    const newProvider = new SocketIOProvider(Config.wss_uri, room, doc, {
        auth: {
            token: authToken,
        },
        autoConnect: true,
    });

    const outputPack = {
        wsProvider: newProvider, 
        awareness: newProvider.awareness, 
        binder: binder as Binder<State>,   
        doc,
    }

    connectionStore.set(room, outputPack);

    return outputPack;
}

function useStateBackendSync<
    State extends {[member: string]: {};}, 
    Actions, 
    AwarenessItem extends IDefaultAwarenessItem = IDefaultAwarenessItem
>(
    room: string, 
    reducer: (state: State, actions: Actions) => State, 
    options?: IUseStateBackendSyncOptions<State, AwarenessItem>,
): [State, AwarenessItem[], (action:  Actions) => void] {
    const {user, authToken} = useUserState();
    const stateRef = useRef<AwarenessItem[]>();
    const refreshToken = useRefreshToken();

    const {wsProvider, awareness, binder, doc} = getConnection<State, AwarenessItem>(authToken, room, options);


    // send updated token to socket when authToken changes
    useEffect(() => {
        wsProvider.socket.auth = {
            token: authToken,
        };
        wsProvider.socket.emit("update_token", authToken);
    }, [authToken]);

    // on unauthenticated event => refresh token
    wsProvider.socket.on("unauthenticated", async (ev: any) => {
        await refreshToken();
    });

    // AUTHENTICATION
    wsProvider.socket.auth = {token: authToken};

    if (!wsProvider.socket.connected) {
        wsProvider.socket.connect();
    }



    // Awareness data handling
    useEffect(() => {
        awareness.setLocalStateField('user', user);

        // Handle component unmount
        return () => {
            // Clear the local user's awareness state
            awareness.setLocalStateField('user', undefined);
            
            // Wait before destroying connection to send awareness update
            setTimeout(() => {
                doc.destroy();
                awareness.destroy();
                wsProvider.destroy();
                connectionStore.delete(room);
            }, 100);
        };
    }, [user]);

    useEffect(() => () => {
        console.log("Unmounte useStateBackendSync");
    }, []);
 

    const getState = (): AwarenessItem[] => {
        let userState: AwarenessItem[] = [];
        //@ts-ignore
        awareness.getStates().forEach((value) => {
            const state = value as AwarenessItem;
            if (userState.find(item => item?.user?._hid === state?.user?._hid) || !state?.user?._hid) {
                return;
            }
    
            userState.push(state)
        });

        return userState;
    };

    // AWARENESS PART
    if (!stateRef.current) {
        stateRef.current = getState();
    }
    
    // getSnaptshot function for useSyncExternalStore
    const getSnapshot = useCallback(() => {
        if (!stateRef.current) return [];
        return stateRef.current;
    }, []);

    // subscriber function for useSyncExternalStore
    const subscribe = useCallback(
        (awareness: Awareness, callback: () => void) => {
            const onChange = () => {
                stateRef.current = getState();
                callback();

                if (options?.onAwarenessChange) {
                    options.onAwarenessChange(stateRef.current);
                }
            };
            awareness.on("change", onChange);
            return () => awareness.off("change", onChange);
        },
        []
    );


    const selection = useSyncExternalStore(binder.subscribe, binder.get, binder.get,)
    const awarenessData = useSyncExternalStore<AwarenessItem[]>((callback) => subscribe(awareness, callback), getSnapshot)

    const dispatch = (action: Actions) => {
        binder.update(state => {
            state = reducer(state, action);
        });
    };

    return [selection, awarenessData, dispatch];
}

export default useStateBackendSync;