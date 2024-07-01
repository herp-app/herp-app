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
import { untrackDeep } from './helper';

interface IDefaultAwarenessItem {
    user: IUser;
}

interface IUseStateBackendSyncOptions<State, AwarenessItem> {
    initialState?: State;
    authToken?: string, 
    onChange?: (state: State) => void;
    onRemoteChange?: (state: State) => void;
    onAwarenessChange?: (state: AwarenessItem[]) => void;
    onUnauthenticated?: () => void;
}

interface IStorePack<State extends {[member: string]: {};} = {[member: string]: {};}> {
    wsProvider: SocketIOProvider, 
    awareness: Awareness, 
    binder: Binder<State>, 
    doc: Y.Doc,
}

const connectionStore: Map<string, IStorePack> = new Map();



const getConnection = <
    State extends {[member: string]: {};}, 
    AwarenessItem
>(
    room: string,
    options?: IUseStateBackendSyncOptions<State, AwarenessItem>
) => {
    const data = connectionStore.get(room);
    if (data) {
        return data as IStorePack<State>;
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
            token: options?.authToken,
        },
        autoConnect: true,
    });

    // on unauthenticated event => refresh token
    newProvider.socket.on("unauthenticated", async (ev: any) => {
        if (options?.onUnauthenticated) {
            options.onUnauthenticated();
        }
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

    const {awareness, binder, wsProvider} = getConnection<State, AwarenessItem>(room, {
        ...options,
        authToken,
        onUnauthenticated: () => { refreshToken(); },
    });


    // send updated token to socket when authToken changes
    useEffect(() => {
        const { wsProvider } = getConnection<State, AwarenessItem>(room);
        wsProvider.socket.auth = {
            token: authToken,
        };
        wsProvider.socket.emit("update_token", authToken);
    }, [authToken, room]);


    // Awareness data handling
    const getState = useCallback((): AwarenessItem[] => {
        const { awareness } = getConnection<State, AwarenessItem>(room);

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
    }, [room]);

    if (!wsProvider.socket.connected) {
        wsProvider.socket.connect();
    }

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
                callback(); // Callback from useSyncExternalStore to fire an update to run new getSnapshot

                if (options?.onAwarenessChange) {
                    options.onAwarenessChange(stateRef.current);
                }
            };
            awareness.on("change", onChange);
            return () => awareness.off("change", onChange);
        },
        [getState, options]
    );


    const selection = useSyncExternalStore(binder.subscribe, binder.get, binder.get,);
    const awarenessData = useSyncExternalStore<AwarenessItem[]>((callback) => subscribe(awareness, callback), getSnapshot);


    // Sets awareness on mount and removes it after unmount
    // This block must be run after awar
    useEffect(() => {
        const { awareness, wsProvider, doc } = getConnection<State, AwarenessItem>(room);
        
        const awarenessSend = setTimeout(() => {
            awareness.setLocalStateField('user', untrackDeep(user));
        }, 500);

        // Handle component unmount
        return () => {
            clearTimeout(awarenessSend);

            // Clear the local user's awareness state
            awareness.setLocalStateField('user', undefined);
            
            // Wait before destroying connection to send awareness update
            setTimeout(() => {
                doc.destroy();
                awareness.destroy();
                wsProvider.destroy();
                connectionStore.delete(room);
                wsProvider.socket.disconnect();
            }, 100);
        };
    }, [user, room]);


    const dispatch = (action: Actions) => {
        binder.update(state => {
            state = reducer(state, action);
        });
    };

    return [selection, awarenessData, dispatch];
}

export default useStateBackendSync;