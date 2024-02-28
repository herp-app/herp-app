import { useCallback, useRef } from "react";
import { useContext, useEffect } from "react";
import { io, Socket } from "socket.io-client";
import { UsersContext } from "../components/user/UserContext";
import Config from "../Config";

let namespaces: {[key: string]: Socket} = {
    "/": io(Config.backend_uri),
};

export function socketSend<M>(type: string, namespace?: string): (message: M) => void {
    return (message: M) => {
        let socket = namespaces["/"];
        if (namespace) {
            if (!namespaces.hasOwnProperty(namespace)) {
                console.warn("The namespace is not registered yet. Please use useWebSocket before.");
                return;
            } 
            socket = namespaces[namespace];
        }
    
        if (socket.connected) {
            socket.emit(type, message);
        }
    }
}

/**
 * use an endpoint over the websocket connection.
 * <T, M> T = response data, M is optional for different request data
 * @param type socket message id
 * @param namespace  namespace of the socket
 * @returns 
 */
export function useWebSocket<T, M = T>(callback:(message: T) => void, type: string, namespace?: string): (message: M) => void {
    const {authToken, dispatch} = useContext(UsersContext);
    const mounted = useRef(true);

    let socket = namespaces["/"];
    if (namespace) {
        if (!namespaces.hasOwnProperty(namespace)) {
            namespaces[namespace] = io(Config.backend_uri + namespace, { 
                 reconnectionDelayMax: 10000,  
                 auth: {
                     token: authToken,
                    }
            });

            namespaces[namespace].on("connect_error", (err: Error) => {
                if (err.message === "not authenticated") {
                    // dispatch({type: "USER_LOGOUT"});
                }
            });
            namespaces[namespace].on("unauthenticated", () => {
                dispatch({type: "USER_LOGOUT"});
            });
        } 
        
        socket = namespaces[namespace];
    }

     // act on authToken change caused by login or logout
     useEffect(() => {
        // Login from System
        if (authToken && !socket.connected && (!socket.auth || !socket.auth.hasOwnProperty("token"))) {
            socket.auth = {
                token: authToken,
            };
            socket.connect();
        }

        // Logout from System
        if (!authToken) {
            socket.auth = {};
            socket.disconnect();
        }
    }, [authToken, socket]);


    useEffect(() => {
        mounted.current = true;
        function listener(data: T) {
            if (mounted.current === false) {
                return;
            }
            callback(data);
        };
        socket.on(type, listener);

        return () => {
            socket.off(type, listener);
        }
    })

    const defaultNamespace = namespaces[namespace ? namespace : "/"];
    const sendMessage = useCallback((message: M) => {
        defaultNamespace.emit(type, message);
    }, [defaultNamespace , type]);

    return sendMessage;
}
