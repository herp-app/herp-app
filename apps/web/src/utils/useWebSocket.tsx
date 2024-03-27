import { useCallback, useRef } from "react";
import { useContext, useEffect } from "react";
import { io, Socket } from "socket.io-client";
import { UsersContext } from "../components/user/UserContext";
import Config from "../Config";
import axios from "axios";

let namespaces: {[key: string]: Socket} = {
    "/": io(Config.wss_uri),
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
let unauthorized: boolean = false;
export function useWebSocket<T, M = T>(callback:(message: T, send: (message: M) => void) => void, type: string, namespace?: string): (message: M) => void {
    const {authToken} = useContext(UsersContext);
    const mounted = useRef(true);
    const namesp = namespace ? namespace : "/";


    const reconnect = async () => {
        let s = namespaces[namesp];
        if (s.connected === false) {
            await refreshToken();
            s.connect();
        }
    };

    const connect = async () => {
        if (namesp && namesp !== "/") {
            if (!namespaces.hasOwnProperty(namesp)) {
                namespaces[namesp] = io(Config.wss_uri + namesp, { 
                    reconnectionDelayMax: 1000,  
                    auth: {
                        token: authToken,
                    }
                });


                namespaces[namesp].on("connect", () => {
                    console.log(namespace, "Connected");
                    unauthorized = false;
                });
    
    
                namespaces[namesp].on("disconnect", async (reason) => {
                    await reconnect();
                });
            } else {
                reconnect();
            }
        }
    };

    const refreshToken = async () => {
        let s = namespaces[namesp];

        try {
            const authToken = await axios.post(`${Config.backend_uri}/users/refresh`, {});
            if (authToken?.data?.token) {
                s.auth = {
                    token: authToken.data.token,
                };

                return;
            }
            console.log("Error on Axios refresh", authToken);
        } catch (e) {
            console.log("Error on refreshing token", e);
        }
    }


    connect();
    let socket = namespaces[namesp];

    const sendMessage = useCallback((message: M) => {
        socket.emit(type, message);
    }, [socket , type]);


    // Add eventlistener
    useEffect(() => {
        mounted.current = true;
        function listener(data: T) {
            if (mounted.current === false) {
                return;
            }
            callback(data, sendMessage);
        };

        socket.on(type, listener);

        return () => {
            socket.off(type, listener);
        }
    });

    return sendMessage;
}
