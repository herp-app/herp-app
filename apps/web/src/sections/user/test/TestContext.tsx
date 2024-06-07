import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import * as Y from 'yjs'
import { SocketIOProvider } from 'y-socket.io'
import { Binder, bind } from 'immer-yjs'
import Config from '../../../Config';
import {useSyncExternalStore} from 'react';
import { UsersContext } from '../../../components/user/UserContext';
import { type Awareness } from "y-protocols/awareness";
import { IUser } from 'herp-types/src/dataTypes';
import { useRefreshToken } from '../../../components/user/Login';

// Some context actions not needed for collaboration
export type TestStateActions = {
    type: "COUNT_UP";
} | {
    type: "COUNT_DOWN";
};

interface ITestState {
    [member: string]: {};
    count: number;
}
interface IAwarenessStateItem {
    user: IUser;
}
type AwarenessState = IAwarenessStateItem[];







// define a helper hook
function useBackendState(initialState?: ITestState): [ITestState, AwarenessState, (action: TestStateActions) => void] {
    const {user, authToken} = useContext(UsersContext);
    const stateRef = useRef<AwarenessState>();
    const refreshToken = useRefreshToken();

    const [wsProvider, awareness, binder]: [SocketIOProvider, Awareness, Binder<ITestState>] = useMemo(() => {
        const doc: Y.Doc = new Y.Doc();

        // set initial data to yjs doc
        if (initialState) {
            for (const [key, value] of Object.entries(initialState)) {
                doc.getMap("data").set(key, value);
            }
        }

        const binder = bind<ITestState>(doc.getMap('data'));

        const newProvider = new SocketIOProvider(Config.wss_uri, 'roomContext', doc, {
            auth: {
                token: authToken,
            },
            autoConnect: true,
        });

        return [
            newProvider, 
            newProvider.awareness, 
            binder,   
        ]
    }, []);

    useEffect(() => {
        wsProvider.socket.auth = {
            token: authToken,
        };
        wsProvider.socket.emit("update_token", authToken);
    }, [authToken]);


    useEffect(() => {

        awareness.setLocalStateField('user', user);

        // Handle component unmount
        return () => {
            console.log("Unmount and kick awareness");
            // Clear the local user's awareness state
            awareness.setLocalStateField('user', null);
      
            // Wait before destroying connection to send awareness update
            setTimeout(() => {
                wsProvider.destroy();
            }, 100);
        };
      }, [user, awareness, wsProvider]);



    const getState = (): AwarenessState => {
        let userState: AwarenessState = [];
        //@ts-ignore
        awareness.getStates().forEach((value) => {
            const state = value as IAwarenessStateItem;
            if (userState.find(item => item?.user?._hid === state?.user?._hid) || !state?.user?._hid) {
                return;
            }
    
            userState.push(state)
        });

        return userState;
    };

    wsProvider.socket.on("unauthenticated", async (ev: any) => {
        await refreshToken();
    });


    // AUTHENTICATION
    wsProvider.socket.auth = {token: authToken};

    if (!wsProvider.socket.connected) {
        wsProvider.socket.connect();
    }

    // AWARENESS PART
    if (!stateRef.current) {
        stateRef.current = getState();
    }
    
    const getSnapshot = useCallback(() => {
        if (!stateRef.current) return [];
        return stateRef.current;
    }, []);

    const subscribe = useCallback(
        (awareness: Awareness, callback: () => void) => {
            const onChange = () => {
            stateRef.current = getState();
            callback();
        };

            
            awareness.on("change", onChange);
            return () => awareness.off("change", onChange);
        },
        []
    );




    const selection = useSyncExternalStore(binder.subscribe, binder.get, binder.get,)
    const awarenessData = useSyncExternalStore<AwarenessState>((callback) => subscribe(awareness, callback), getSnapshot)

    const reducer = (action: TestStateActions) => {
        binder.update(state => {
            if (!state.count) {
                state.count = 0;
            }
    
            switch (action.type) {
                case "COUNT_UP":
                    state.count++;
                    break;
                case "COUNT_DOWN":
                    state.count--;
                    break;
            }
        });
    };

    wsProvider.on("connection-close", () => {
        console.log("Closed connection", wsProvider.socket.id);
    });

    wsProvider.on("status", (status: "connected" | "connecting" | "disconnected" ) => {
        console.log("Should load initial data", status);
    })

    wsProvider.on("sync", () => {

    });

    

    return [selection, awarenessData, reducer]
}

export {
    useBackendState,
}