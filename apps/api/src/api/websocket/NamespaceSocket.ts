import { Socket, Server, Namespace } from "socket.io";
import { DefaultEventsMap, EventsMap } from "socket.io/dist/typed-events";
import * as  jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig';
import { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import User from "../../system/user/User";
import UserService from "../../system/user/UserService";

const _tokenStore: Map<string, string> = new Map();
/**
 * Abstract class for each namespace. Handles authentication for each namespace.
 *
 * @export
 * @abstract
 * @class NamespaceSocket
 */
export default abstract class NamespaceSocket<ListenerEventMap extends EventsMap = DefaultEventsMap, EmitEventMap extends EventsMap = DefaultEventsMap> {

    protected _ws: Namespace<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>>;
    private _namespace: string | RegExp;



    constructor(ws: Server<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>>, namespace: string | RegExp) {
        this._namespace = namespace;
        this._ws = ws.of(namespace) as Namespace<
            EventListenerMap<ListenerEventMap & ISocketEventsClient>, 
            EventListenerMap<EmitEventMap & ISocketEventsServer>>,
            {},
            {
                user: User,
            };

        this._ws.on("connection", async (socket) => {
            _tokenStore.set(socket.id, socket.handshake.auth.token);

            socket.use((event, next) => {

                if (event[0] === "update_token") {
                    return next();
                }

                try {
                    const token = _tokenStore.get(socket.id).replace("Bearer ", "");
                    jwt.verify(token, Configs.getServerConfigs().jwtSecret);

                    // const decodedToken = jwt.decode(token);
                    // if (!socket.User) {
                    //     UserService.getInstance().getUserById(decodedToken["id"]).then(user => {
                    //         socket.User = user;
                    //     });
                    // }

                    if (socket.checkDisconnect) {
                        clearTimeout(socket.checkDisconnect);
                        delete socket.checkDisconnect;
                    }
                    
                } catch (e) {
                    // @ts-ignore
                    socket.emit("unauthenticated");
                    // disconnect to prevent sending messages to unauthenticated clients

                    clearTimeout(socket.checkDisconnect);
                    socket.checkDisconnect = setTimeout(() => {
                        try {
                            const token = _tokenStore.get(socket.id);
                            jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
        
                            if (socket.checkDisconnect) {
                                clearTimeout(socket.checkDisconnect);
                                delete socket.checkDisconnect;
                            }
                        } catch (e) {
                            socket.disconnect();
                        }
                    }, 5000);
                    return next();
                }

                return next();
            });


            // @ts-ignore
            socket.on("update_token", (token: string) => {
                try {
                    jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
                    _tokenStore.set(socket.id, token);
                } catch (e) {
                    socket.disconnect();
                }
            });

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
        if (!socket) {
            //@ts-ignore
            this._ws.emit(name, message);
            return;
        }

    }

}