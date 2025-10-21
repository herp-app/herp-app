import type { DefaultEventsMap } from "socket.io";
import NamespaceSocket from "../NamespaceSocket.js";
import { Server} from "socket.io";

export default class DefaultNamespace extends NamespaceSocket {

    constructor(ws: Server<DefaultEventsMap, DefaultEventsMap>) {
        super(ws, "/");
    }

    protected _socket(socket) {

        // Message event
        socket.on("me", (message) => {
            socket.emit("me", socket.User);
        });
    }
}