import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useRefreshToken } from "../../components/user/Login";
import { useCallback, useContext, useMemo, useRef } from "react";
import { UsersContext } from "../../components/user/UserContext";

const manager = new Manager(Config.wss_uri, {
    reconnectionDelayMax: 10000,
  });
  

// all socket objects for a namespace
let socketStates: {[key: string]: Socket} = {
    "/": manager.socket("/"),
};

let token: string = "";

export default function useSocketConnection(namespace: string = "/"): [Socket, (doNotAddToPipeline: boolean) => void] {
const refreshToken = useRefreshToken();
    const {authToken} = useContext(UsersContext);
    const syncSendInPipeline = useRef<boolean>(false);
    const messageSendInPipeline = useRef<boolean>(false);
    const lastChecksum = useRef<string>("");
    token = authToken;

    /**
     * 
     * @param doNotAddToPipeline tells not to set the syncSendInPipeline flag but perform a sync when the flag is still set.
     */
    const sync = useCallback((doNotAddToPipeline: boolean = false) => {
        if (!doNotAddToPipeline) {
            syncSendInPipeline.current = true;
        }

        if (socketStates[namespace] && !messageSendInPipeline.current && syncSendInPipeline.current) {
            socketStates[namespace].emit("sync", {checksum: lastChecksum.current});
            syncSendInPipeline.current = false;
        }
    }, [namespace]);

    if (namespace && namespace !== "/") {
        if (!socketStates.hasOwnProperty(namespace)) {
            socketStates[namespace] = manager.socket(namespace, { 
                auth: {
                    token,
                }
            });

            // perform a sync on connect
            socketStates[namespace].on("connect", () => {
                sync();
            });

            // this event is send by server when authenticationToken expired => try to refresh and reconnect
            socketStates[namespace].on("unauthenticated", async () => {
                const newToken = await refreshToken();
                if (newToken) {
                    token = newToken;
                    socketStates[namespace].connect();
                }
            });

            // this occurs when server restarts or connection lost. try to refresh once.
            socketStates[namespace].on("connect_error", async (error: Error) => {
                const newToken = await refreshToken();
                if (newToken) {
                    token = newToken;
                    
                    socketStates[namespace].connect();
                }
            });
        }
        
        if (socketStates.hasOwnProperty(namespace)) {
            if (!socketStates[namespace].active) {
                socketStates[namespace].connect();
                sync();
            }
        }
    }
    
    // Update token and reconnect
    if (token === "" && authToken) {
        token = authToken;
    }

    socketStates[namespace].auth = {token: authToken};

    return [useMemo(() => socketStates[namespace], [namespace]), sync];
}