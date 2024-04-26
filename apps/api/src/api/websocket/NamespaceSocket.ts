import { Socket, Server, Namespace } from "socket.io";
import { DefaultEventsMap, EventsMap } from "socket.io/dist/typed-events";
import * as  jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig';
import UserService from "../../system/user/UserService";
import { generateChecksum } from "../../system/utils/helper";
import { EventListenerMap, EventMessageLog, ISocketEventMeta, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import User from "../../system/user/User";


/**
 * Abstract class for each namespace. Handles authentication for each namespace.
 *
 * @export
 * @abstract
 * @class NamespaceSocket
 */
export default abstract class NamespaceSocket<ListenerEventMap extends EventsMap = DefaultEventsMap, EmitEventMap extends EventsMap = DefaultEventsMap> {

    protected _ws: Namespace<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>>;
    private _namespace: string;

    private _messageStack: EventMessageLog<EmitEventMap>[] = [];

    constructor(ws: Server<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>>, namespace: string) {
        this._namespace = namespace;
        this._ws = ws.of(namespace) as Namespace<
            EventListenerMap<ListenerEventMap & ISocketEventsClient>, 
            EventListenerMap<EmitEventMap & ISocketEventsServer>>,
            {},
            {
                user: User,
            }
        ;

        // Authentication middleware on connection setup
        this._ws.use((socket, next) => {
            try {
                const token = socket.handshake.auth.token.replace("Bearer ", "");
                jwt.verify(token, Configs.getServerConfigs().jwtSecret);
                const decodedToken = jwt.decode(token);
                UserService.getInstance().getUserById(decodedToken["id"]).then(user => {
                    socket.User = user;
                    next();
                });
            } catch (e) {
                const err = new Error("not authenticated");
                next(err);
            }            
        });

        this._ws.on("connection", (socket) => {
            // Authentication middleware on every request
            socket.use((event, next) => {
                try {
                    const token = socket.handshake.auth.token.replace("Bearer ", "");
                    jwt.verify(token, Configs.getServerConfigs().jwtSecret);
                } catch (e) {
                    const err = new Error("not authenticated");
                    next(err);
                    return;
                }
                           
                // Accept Acknowledge (Last function should always be acknowledge function)
                // This tells the client if an event was accepted after authentication. 
                // Otherwise its timeout function will tell to resend after refresh token.
                const acknowledgeCallback = event[event.length - 1];
                if (typeof acknowledgeCallback === "function") {
                    acknowledgeCallback({received: true});
                }
                next();
            });

            // // Error catcher
            socket.on("error", (err) => {
                if (err && err.message === "not authenticated") {
                    // @ts-ignore
                    socket.emit("unauthenticated");
                    // disconnect to prevent sending messages to unauthenticated clients
                    socket.disconnect();
                }

                return err;
            });


            // Listen to a sync message to resend messages based on transmitted checksum
            // @ts-ignore
            socket.on("sync", async (message) => {
                if (message.checksum !== undefined) {
                    if (this._messageStack[this._messageStack.length - 1]?.meta.checksum === message.checksum) {
                        return;
                    }

                    // find index of last received checksum
                    const lastMessageIndex = this._messageStack.findIndex(m => m.meta.checksum === message.checksum);
                    // send all missing packages
                    if (lastMessageIndex <= this._messageStack.length) {
                        for (const m of this._messageStack.slice(lastMessageIndex)) {
                            //@ts-ignore due to some not working type resolving
                            socket.emit(m.name, m.message, m.meta);
                        }
                    }
                }
            })

            // Apply all listener
            this._socket(socket);
        });
    }

    /**
     * Get the namespace socket instance.
     *
     * @readonly
     * @memberof NamespaceSocket
     */
    public get namespace() {
        return this._namespace;
    }


    /**
     * overwritable method to apply listeners/logic on each connected socket.
     *
     * @protectede
     * @param {Socket} socket
     * @memberof NamespaceSocket
     */
    protected _socket(socket: Socket<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>, DefaultEventsMap, any>) {

        
    }


    public emit<K extends keyof EmitEventMap, T extends EmitEventMap[K]>(name: K, message: T, socket?: Socket): void {
        const meta: ISocketEventMeta = {
            checksum: generateChecksum({message, date: new Date()} ),
        }
        if (!socket) {
            // validate authentication of all sockets
            this._ws.sockets.forEach((connectedSocket) => {
                try {
                    const token = connectedSocket.handshake.auth.token.replace("Bearer ", "");
                    jwt.verify(token, Configs.getServerConfigs().jwtSecret);
                } catch (e) {
                    // @ts-ignore
                    connectedSocket.emit("unauthenticated");
                    // disconnect to prevent sending messages to unauthenticated clients
                    connectedSocket.disconnect();
                }
            });

            this._messageStack.push({name, message, meta});
            //@ts-ignore
            this._ws.emit(name, message, meta);
            return;
        }
        
        if (socket) {
            this._messageStack.push({name, message, meta});
            //@ts-ignore
            socket.emit(name, message, meta);
            return;
        }
    }

}