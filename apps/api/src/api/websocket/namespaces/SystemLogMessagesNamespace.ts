import type { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { Socket, DefaultEventsMap } from "socket.io";
import NamespaceSocket from "../NamespaceSocket.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import type { ISystemLogMessage } from "../../../system/systemLogMessages/SystemLogMessageService.js";

type SystemLogEventsServer = {
    log: ISystemLogMessage;
    initialLogs: ISystemLogMessage[];
};

export default class SystemLogMessagesNamespace extends NamespaceSocket<{}, SystemLogEventsServer> {

    constructor(ws) {
        super(ws, "/system-log-messages");
    }

    protected _socket(socket: Socket<EventListenerMap<{} & ISocketEventsClient>, EventListenerMap<SystemLogEventsServer & ISocketEventsServer>, DefaultEventsMap, any>): void {
        // Send recent logs on connection
        const serverLogs = SystemLogMessageService.getInstance().readLogs("server", 100);
        const clientLogs = SystemLogMessageService.getInstance().readLogs("client", 100);
        const allLogs = [...serverLogs, ...clientLogs]
            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

        this.emit("initialLogs", allLogs, socket);

        // Listen for new logs and forward to connected clients
        const onNewLog = (log: ISystemLogMessage) => {
            this.emit("log", log, socket);
        };

        SystemLogMessageService.getInstance().onLog(onNewLog);

        socket.on("disconnect", () => {
            SystemLogMessageService.getInstance().offLog(onNewLog);
        });
    }
}
