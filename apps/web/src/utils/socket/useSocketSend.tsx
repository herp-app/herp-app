import { useCallback, useRef } from "react";
import { ISocketEventsClient } from "herp-types";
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
    const messageSendInPipeline = useRef<boolean>(false);
    const [socket, sync] = useSocketConnection(namespace ? namespace : "/");

    const sendMessage = useCallback((message: (Emit & ISocketEventsClient)[M]) => {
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

    return sendMessage;
}
