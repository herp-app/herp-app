import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useRefreshToken } from "../../components/user/Login";
import { useCallback, useEffect, useMemo, useRef} from "react";
import { useUserState } from "../../components/user/UserContext";
import crypto, { createHash } from "crypto";

type EmitArgs = [event: string, ...args: any[]];

const manager = new Manager(Config.wss_uri, {
    reconnectionDelayMax: 10000,
  });
  

// all socket objects for a namespace
let defaultSocket: Socket = manager.socket("/");
let socketStates: Map<string, Socket> = new Map();

export default function useSocketConnection(namespace: string = "/"): [Socket, (ev: string, ...args: any[]) => void] {
    const refreshToken = useRefreshToken();
    const {authToken} = useUserState();
    const messagesToResend = useRef<EmitArgs[]>([]);
    const performUpdateToken = useRef(true);


    const socket = useMemo(() => {
        if (namespace && namespace !== "/") {
            if (!socketStates.has(namespace)) {
                const connection = manager.socket(namespace, { 
                    auth: {
                        token: authToken,
                    }
                });
                socketStates.set(namespace, connection);
            }
        }
        
        return socketStates.get(namespace) ?? defaultSocket;
    }, [namespace, authToken]);

    const resendQueue = useCallback(() => {
        if (!socket.connected) {
            return;
        }
        for (const [ev, args] of messagesToResend.current) {
            try {
                socket.emit(ev, ...args);
            } catch (e) {
                socket.emit(ev);
            }
        }
        messagesToResend.current = [];
    }, [socket]);


    useEffect(() => {
        const handleConnection = () => {
            resendQueue();
        };

        const handleUnauthenticated = async (ev: any) => {
                performUpdateToken.current = true;
                await refreshToken();
                messagesToResend.current.push(ev);
        }

        socket.on("connected", handleConnection);
        socket.on("unauthenticated", handleUnauthenticated);

        return () => {
            socket.off("connected", handleConnection);
            socket.on("unauthenticated", handleUnauthenticated);
            socket.disconnect();
        }
    }, [socket, resendQueue, refreshToken]);

    useEffect(() => {
        socket.emit("update_token", authToken);
        performUpdateToken.current = false;
        // socket.auth = {token: authToken};

        resendQueue();

    }, [authToken, socket, resendQueue]);
    

    const emit = useCallback((ev: string, ...args: any[]) => {
        if (!socket.connected) {
            performUpdateToken.current = true;
            socket.connect();
        }
        if (performUpdateToken.current) {
            console.log("Put message into queue")
            messagesToResend.current.push([ev, args]);
            return;
        }

        socket.emit(ev, ...args);
    }, [socket]);

    return [socket, emit];
}