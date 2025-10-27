import type { ISocketEventsClient } from "herp-types";
import { useCallback } from "react";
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
export function useSocketSend<Emit extends EventMap, M extends keyof (Emit & ISocketEventsClient)>(
        type: M,
        namespace?: string
    ): (message: (Emit & ISocketEventsClient)[M]) => void {
    const [socket] = useSocketConnection(namespace ? namespace : "/");

    const sendMessage = useCallback((message: (Emit & ISocketEventsClient)[M]) => {
        //@ts-ignore
        socket.emit(type, message);
    }, [socket, type]);

    return sendMessage;
}
