import NamespaceSocket from "../NamespaceSocket";
import { Server} from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";

 type  Events = { eventName: "bundles:update", payload: Date }
                        |   { eventName: "entities:update", payload: Date }
                        |   { eventName: "menus:update", payload: Date }
                        |   { eventName: "personas:update", payload: Date }
                        |   { eventName: "content:update", payload: {id: string, date: Date} }
                        ;

/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class EventNamespace extends NamespaceSocket {

    constructor(ws: Server<DefaultEventsMap, DefaultEventsMap>) {
        super(ws, "/events");
    }

    /**
     * send an Event with a given payload
     *
     * @param {Events} event
     * @memberof EventNamespace
     */
    public sendEvent(event: Events) {
        const payload = event["payload"] ? event["payload"] : Math.random();
        this._ws.emit(event.eventName, payload);
    }
}