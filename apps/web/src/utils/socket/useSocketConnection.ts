import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useRefreshToken } from "../../components/user/Login";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useUserState } from "../../components/user/UserContext";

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
    const firstTimeToken = useRef(authToken);

    const socket = useMemo(() => {
        if (namespace && namespace !== "/") {
            if (!socketStates.has(namespace)) {
                const connection = manager.socket(namespace, { 
                    auth: {
                        token: firstTimeToken.current,   
                    }
                });
                socketStates.set(namespace, connection);
            }
        }
        const s = socketStates.get(namespace) ?? defaultSocket;
        if (!s.connected) {
            s.connect();
        }
        return s;
    }, [namespace]);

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
            console.log("Connected", messagesToResend.current, socket);
            performUpdateToken.current = false;
            resendQueue();
        };

        const handleDisconnect = () => {
            console.log("Disconnected", messagesToResend.current, socket);
        };

        const handleUnauthenticated = async (ev: any) => {
            performUpdateToken.current = true;
            messagesToResend.current.push(ev);
            const token = await refreshToken();
            socket.emit("update_token", token);
            socket.auth = {token: token};
            performUpdateToken.current = false;
            resendQueue();
        }

        socket.on("disconnect", handleDisconnect);
        socket.on("connect", handleConnection);
        socket.on("unauthenticated", handleUnauthenticated);
        
        return () => {
            socket.off("disconnect", handleDisconnect);
            socket.off("connect", handleConnection);
            socket.on("unauthenticated", handleUnauthenticated);
            socket.disconnect();
        }
    }, [socket, resendQueue, refreshToken]);
    

    const emit = useCallback((ev: string, ...args: any[]) => {
        if (!socket.connected) {
            socket.connect();
        }

        if (performUpdateToken.current) {
            messagesToResend.current.push([ev, args]);
            return;
        }
        socket.emit(ev, ...args);
    }, [socket]);

    return [socket, emit];
}