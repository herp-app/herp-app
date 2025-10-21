import type { SystemEventsServer, SystemEventsClient } from "herp-types";
import NamespaceSocket from "../NamespaceSocket.js";


/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class EventNamespace extends NamespaceSocket<SystemEventsClient, SystemEventsServer> {

    constructor(ws) {
        super(ws, "/events");
    }
}