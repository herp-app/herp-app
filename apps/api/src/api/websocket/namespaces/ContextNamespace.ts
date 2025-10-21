import type { ContextEventsClient, ContextEventsServer, EventListenerMap } from "herp-types";
import type { IContext, IContextData } from "../../../system/contexts/Context.js";
import NamespaceSocket from "../NamespaceSocket.js";
import { Socket} from "socket.io";
import ContextResolver from "../../../resolvers/ContextResolver.js";




/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class ContextsNamespace extends NamespaceSocket<ContextEventsClient<IContextData>, ContextEventsServer<IContextData>> {

    private _socketContexts: {[key: string]: Array<string>} = {};

    constructor(ws) {
        super(ws, "/context");
    }

    protected _socket(socket: Socket<EventListenerMap<ContextEventsClient<IContextData>>, EventListenerMap<ContextEventsServer<IContextData>>>) {

        // Listener to onUpdate events to notify other participants when changes occur.
        const onUpdate = (context: IContext, source?: string) => {
            if (source === "socket") {
                return;
            }
            
            this.emit("update", {contextId: context._hid.toString(), data: context.data}, socket);
        };
        
        // Receives create events from socket connection
        socket.on("create", async (message) => {
             const newContext = await ContextResolver.getInstance().createContext({
                 data: {},
                //  root: message,
             }, socket.User);

            if (!this._socketContexts[socket.id]) {
                this._socketContexts[socket.id] = [];
            }

            this._socketContexts[socket.id].push(newContext._hid.toString());

            // adds listener to onUpdate
            ContextResolver.getInstance().onUpdate(newContext._hid.toString(), onUpdate);

            this.emit("created", {
                 transferId: message.transferId,
                 contextId: newContext._hid.toString(),
             }, socket);
        });

        // Receives disconnect events from socket connection
        socket.on("disconnect", async () => {
            if (this._socketContexts[socket.id]) {
                for (const id of this._socketContexts[socket.id]) {
                    ContextResolver.getInstance().clearContext(id, socket.User);
                }
            }
        });

        socket.on("update", async (message) => {
            await ContextResolver.getInstance().updateContext(message.contextId, message.data, socket.User, "socket");
        });
    }
}