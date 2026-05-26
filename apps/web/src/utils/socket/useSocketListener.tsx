import type { ISocketEventsClient } from "herp-types";
import { useEffect } from "react";
import useSocketConnection from "./useSocketConnection";

type EventMap = {
    [key: string]: any;
}


/**
 * use an endpoint over the websocket connection.
 * <Listener, M, Emit> Listener = response data, M is the message type to use for this hook, Emit is different data for sending 
 * @param type socket message id
 * @param namespace  namespace of the socket
 * @returns 
 */
export function useSocketListener<Listener extends EventMap, M extends keyof (Listener & ISocketEventsClient)>(
        callback:(message: (Listener & ISocketEventsClient)[M]) => void, 
        type: M,
        namespace?: string
    ): void {
    const [socket] = useSocketConnection(namespace ? namespace : "/");

    // Add eventlistener
    useEffect(() => {
        function listener(data: Listener) {
            //@ts-ignore
            callback(data);
        };

        //@ts-ignore
        socket.on(type, listener);
        

        return () => {
            //@ts-ignore
            socket.off(type, listener);
        }
    });
}
