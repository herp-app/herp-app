import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useRefreshToken } from "../../components/user/Login";
import { useContext, useEffect, useMemo} from "react";
import { UsersContext } from "../../components/user/UserContext";

const manager = new Manager(Config.wss_uri, {
    reconnectionDelayMax: 10000,
  });
  

// all socket objects for a namespace
let socketStates: {[key: string]: Socket} = {
    "/": manager.socket("/"),
};

export default function useSocketConnection(namespace: string = "/"): [Socket] {
    const refreshToken = useRefreshToken();
    const {authToken} = useContext(UsersContext);


    if (namespace && namespace !== "/") {
        if (!socketStates.hasOwnProperty(namespace)) {
            socketStates[namespace] = manager.socket(namespace, { 
                auth: {
                    token: authToken,
                }
            });

            socketStates[namespace].on("unauthenticated", async (ev: any) => {
                await refreshToken();
            });
        }
    }

    const socket = socketStates[namespace];

    useEffect(() => {
        socket.auth = {
            token: authToken,
        };
        socket.emit("update_token", authToken);
    }, [authToken]);
    

    socket.auth = {token: authToken};

    if (!socket.connected) {
        socket.connect();
    }

    return [useMemo(() => socketStates[namespace], [namespace])];
}