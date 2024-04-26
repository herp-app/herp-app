import { useCallback, useRef } from "react";
import { useContext, useEffect } from "react";
import { Manager, Socket } from "socket.io-client";
import { UsersContext } from "../components/user/UserContext";
import Config from "../Config";
import { useRefreshToken } from "../components/user/Login";
import { ISocketEventsClient } from "herp-types";

const manager = new Manager(Config.wss_uri, {
  reconnectionDelayMax: 10000,
});


let namespaces: {[key: string]: Socket} = {
    "/": manager.socket("/"),
};

type EventMap = {
    [key: string]: any;
}


/**
 * use an endpoint over the websocket connection.
 * <T, M> T = response data, M is optional for different request data
 * @param type socket message id
 * @param namespace  namespace of the socket
 * @returns 
 */
export function useSocket<T extends EventMap, M extends keyof (T & ISocketEventsClient)>(
        callback:(message: (T & ISocketEventsClient)[M], send: (message: (T & ISocketEventsClient)[M]) => void) => void, 
        type: M,
        namespace?: string
    ): (message: (T & ISocketEventsClient)[M]) => void {
    const {authToken} = useContext(UsersContext);
    const namesp = namespace ? namespace : "/";
    const lastChecksum = useRef<string>("");
    const token = useRef<string>(authToken);
    const messageSendInPipeline = useRef<boolean>(false);
    const syncSendInPipeline = useRef<boolean>(false);
    const refreshToken = useRefreshToken();

    /**
     * 
     * @param doNotAddToPipeline tells not to set the syncSendInPipeline flag but perform a sync when the flag is still set.
     */
    const sync = useCallback((doNotAddToPipeline: boolean = false) => {
        if (!doNotAddToPipeline) {
            syncSendInPipeline.current = true;
        }

        if (namespaces[namesp] && !messageSendInPipeline.current && syncSendInPipeline.current) {
            namespaces[namesp].emit("sync", {checksum: lastChecksum.current});
            syncSendInPipeline.current = false;
        }
    }, [namesp]);

    const connect = async () => {
        if (namesp && namesp !== "/") {
            if (!namespaces.hasOwnProperty(namesp)) {
                namespaces[namesp] = manager.socket(namesp, { 
                    auth: {
                        token: token.current,
                    }
                });

                // perform a sync on connect
                namespaces[namesp].on("connect", () => {
                    sync();
                });

                // this event is send by server when authenticationToken expired => try to refresh and reconnect
                namespaces[namesp].on("unauthenticated", async () => {
                    const newToken = await refreshToken();
                    if (newToken) {
                        token.current = newToken;
                        namespaces[namesp].connect();
                    }
                });

                // this occurs when server restarts or connection lost. try to refresh once.
                namespaces[namesp].on("connect_error", async (error: Error) => {
                    const newToken = await refreshToken();
                    if (newToken) {
                        token.current = newToken;
                        
                        namespaces[namesp].connect();
                    }
                });
            }
            
            if (namespaces.hasOwnProperty(namesp)) {
                if (!namespaces[namesp].active) {
                    namespaces[namesp].connect();
                    sync();
                }
            }
        }
    };





    connect();
    let socket = namespaces[namesp];
    
    // Update token and reconnect
    if (token.current === "" && authToken) {
        token.current = authToken;
    }



    socket.auth = {token: authToken};

    const sendMessage = useCallback((message: M) => {
        const maxRetry = 5;
        let retry = 0;

        // set the send flag to prevent wired ui jumping from a sync in between acknowledge send and receive
        messageSendInPipeline.current = true;

        const send = () => {
            //@ts-ignore
            socket.timeout(500).emit(type, message, {}, (err, response) => {
                retry++;
                if (err && retry <= maxRetry) {
                    send();
                }

                if (response) {
                    messageSendInPipeline.current = false;
                    sync(true);
                }
            });
        }

        send();
    }, [socket , type, sync]);





    // Add eventlistener
    useEffect(() => {
        function listener(data: T) {
            //@ts-ignore
            callback(data, sendMessage);
        };

        //@ts-ignore
        socket.on(type, listener);


        return () => {
            //@ts-ignore
            socket.off(type, listener);
        }
    });

    return sendMessage;
}
