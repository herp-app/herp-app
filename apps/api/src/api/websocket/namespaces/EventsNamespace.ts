import NamespaceSocket from "../NamespaceSocket.js";
import EventLogService from "../../../system/eventLogs/EventLogService.js";
import type EventLog from "../../../system/eventLogs/EventLog.js";
import type { IEventLog } from "../../../system/eventLogs/EventLog.js";
import type { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { Socket, DefaultEventsMap } from "socket.io";


/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class EventNamespace extends NamespaceSocket<{log: IEventLog}, {log: IEventLog}> {

    constructor(ws) {
        super(ws, /^\/events(\/.*)?$/);
    }

    protected _socket(socket: Socket<EventListenerMap<{ log: IEventLog; } & ISocketEventsClient>, EventListenerMap<{ log: IEventLog; } & ISocketEventsServer>, DefaultEventsMap, any>): void {
        const nspName = socket.nsp.name;
        const parts = nspName.split("/").filter(Boolean);
        const source = parts.slice(1);
        const callback = (event: EventLog) => {
            const e = event.getValuesSave();
            this.emit("log", e, socket);
        }
        EventLogService.getInstance().on(source, callback);

        socket.on("disconnect", async () => {
            EventLogService.getInstance().off(callback);
        });
    }


}