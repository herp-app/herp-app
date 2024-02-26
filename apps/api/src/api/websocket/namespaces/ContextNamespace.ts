import NamespaceSocket from "../NamespaceSocket";
import { Server, Socket} from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import { SocketEvents } from "../SocketService";
import ContextResolver from "../../../resolvers/ContextResolver";
import Context, { IContext } from "../../../system/contexts/Context";
import ContextService from "../../../system/contexts/ContextService";

// This type is shared with the client
type  ContextEventsClient = {
    create: {transferId: string};
    update: {contextId: string, data: IContext["data"]}
};
    

// This type is shared with the client
type  ContextEventsServer = {
    created: {transferId: string, contextId: string}
    update: {contextId: string, data: IContext["data"]}
};

/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class ContextsNamespace extends NamespaceSocket {

    private _socketContexts: {[key: string]: Array<string>} = {};

    constructor(ws: Server<SocketEvents<ContextEventsClient>, SocketEvents<ContextEventsServer>>) {
        super(ws, "/context");
    }

    /**
     * send an Event with a given payload
     *
     * @param {Events} event
     * @memberof EventNamespace
     */
    // public sendEvent(event: Events) {
    //     const payload = event["payload"] ? event["payload"] : Math.random();
    //     this._ws.emit(event.eventName, payload);
    // }

    protected _socket(socket: Socket<SocketEvents<ContextEventsClient>, SocketEvents<ContextEventsServer>>): void {

        // Listener to onUpdate events to notify other participants when changes occur.
        const onUpdate = (context: IContext, source?: string) => {
            if (source === "socket") {
                return;
            }
            
            socket.emit("update", {contextId: context._hid.toString(), data: context.data});
        };
        
        // Receives create events from socket connection
        socket.on("create", async (message) => {
             const newContext = await ContextResolver.getInstance().createContext({
                 data: {},
             }, socket.User);

            if (!this._socketContexts[socket.id]) {
                this._socketContexts[socket.id] = [];
            }

            this._socketContexts[socket.id].push(newContext._hid.toString());

            // adds listener to onUpdate
            ContextResolver.getInstance().onUpdate(newContext._hid.toString(), onUpdate);

             socket.emit("created", {
                 transferId: message.transferId,
                 contextId: newContext._hid.toString(),
             });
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