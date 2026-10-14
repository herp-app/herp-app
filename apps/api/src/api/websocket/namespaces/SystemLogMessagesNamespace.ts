import type { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { Socket, DefaultEventsMap } from "socket.io";
import NamespaceSocket from "../NamespaceSocket.js";
import SystemLogMessageResolver from "../../../resolvers/SystemLogMessageResolver.js";
import type { ISystemLogMessage } from "../../../system/systemLogMessages/SystemLogMessageService.js";

type SystemLogEventsServer = {
    log: ISystemLogMessage;
    initialLogs: ISystemLogMessage[];
};

/**
 * Streams the server and client log to the admin log viewer: the recent entries on connection,
 * then each new one. Who receives anything SystemLogMessageResolver decides (`System` read).
 */
export default class SystemLogMessagesNamespace extends NamespaceSocket<{}, SystemLogEventsServer> {

    constructor(ws) {
        super(ws, "/system-log-messages");
    }

    protected _socket(socket: Socket<EventListenerMap<{} & ISocketEventsClient>, EventListenerMap<SystemLogEventsServer & ISocketEventsServer>, DefaultEventsMap, any>): void {
        const resolver = SystemLogMessageResolver.getInstance();

        resolver.readRecentLogs(socket.User)
            .then((logs) => this.emit("initialLogs", logs, socket))
            .catch(() => {
                // Refused, or the roles could not be loaded right now: nothing is sent.
            });

        const unsubscribe = resolver.subscribe(() => socket.User, (log) => this.emit("log", log, socket));
        socket.on("disconnect", () => unsubscribe());
    }
}
