import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useRefreshToken } from "../../components/user/Login";
import { useCallback, useEffect, useMemo, useRef} from "react";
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


    const socket = useMemo(() => {
        if (namespace && namespace !== "/") {
            if (!socketStates.has(namespace)) {
                const connection = manager.socket(namespace, { 
                    auth: {
                        token: authToken,
                    }
                });
                socketStates.set(namespace, connection);
    
                connection.on("unauthenticated", async (ev: any) => {
                    performUpdateToken.current = true;
                    await refreshToken();
                    messagesToResend.current.push(ev);
                });
            }
        }
        
        return socketStates.get(namespace) ?? defaultSocket;
    }, [namespace]);

    useEffect(() => {
        socket.emit("update_token", authToken);
        socket.auth = {token: authToken};

        for (const [ev, args] of messagesToResend.current) {
            try {
                socket.emit(ev, ...args);
            } catch (e) {
                socket.emit(ev);
            }
        }
        messagesToResend.current = [];
        performUpdateToken.current = false;

    }, [authToken, socket]);
    

    const emit = useCallback((ev: string, ...args: any[]) => {
        if (performUpdateToken.current) {
            messagesToResend.current.push([ev, args]);
            return;
        }

        socket.emit(ev, ...args);
    }, [socket]);

    return [socket, emit];
}