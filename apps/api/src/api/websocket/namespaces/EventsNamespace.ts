import NamespaceSocket from "../NamespaceSocket.js";
import EventLogResolver from "../../../resolvers/EventLogResolver.js";
import type { IEventLog } from "../../../system/eventLogs/EventLog.js";
import type { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { Socket, DefaultEventsMap } from "socket.io";


/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * What a socket receives, and whether at all, EventLogResolver decides. Events reach authenticated
 * sockets only; the user is asked when an event is delivered, not when the socket subscribes, so a
 * socket whose handshake token had expired gets its user with the next `update_token` (see
 * NamespaceSocket) and receives from then on.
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
        const unsubscribe = EventLogResolver.getInstance().subscribe(source, () => socket.User, (event) => this.emit("log", event, socket));

        socket.on("disconnect", () => unsubscribe());
    }


}
