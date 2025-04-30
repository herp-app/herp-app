import { Socket, Server, Namespace } from "socket.io";
import { DefaultEventsMap, EventsMap } from "socket.io/dist/typed-events";
import * as  jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig';
import { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import User from "../../system/user/User";
import UserService from "../../system/user/UserService";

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
    private _recheckAuthenticationTime: number = 1500;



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
            socket.token = socket.handshake.auth.token;

            if (socket.handshake.auth.token) {
                const token = socket.handshake.auth.token.replace("Bearer ", "");
                try {
                    jwt.verify(token, Configs.getServerConfigs().jwtSecret);
    
                    await this._loadUser(socket, token);

                    this._checkTokenValidity(socket);
                } catch (e) {
                    // @ts-ignore
                    socket.emit("unauthenticated");
                    // disconnect to prevent sending messages to unauthenticated clients

                    this._checkDisconnect(socket);
                }
            }

            socket.use(async (event, next) => {
                console.log("Message", event);
                if (event[0] === "update_token" || event[0] === "token") {
                    return next();
                }

                try {
                    const token = socket.token.replace("Bearer ", "");
                    jwt.verify(token, Configs.getServerConfigs().jwtSecret);
                    await this._loadUser(socket, token);

                    if (socket.checkDisconnect) {
                        clearTimeout(socket.checkDisconnect);
                        delete socket.checkDisconnect;
                    }
                    
                } catch (e) {
                    // @ts-ignore
                    socket.emit("unauthenticated", event);

                    this._checkDisconnect(socket);
                    return next();
                }

                return next();
            });


            // @ts-ignore
            socket.on("update_token", (token: string) => {
                try {
                    jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
                    socket.token = token;

                    // Add a check reauthenticate after validity 
                    this._checkTokenValidity(socket);
                } catch (e) {
                    socket.disconnect();
                }
            });

            // @ts-ignore
            socket.on("token", (token: string) => {
                try {
                    jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
                    socket.token = token;

                    // Add a check reauthenticate after validity 
                    this._checkTokenValidity(socket);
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

    protected async _loadUser(socket: Socket, token: string) {
        if (!socket.User) {
            const decodedToken = jwt.decode(token);
            socket.User = await UserService.getInstance().getUserById(decodedToken["id"]);
        }
    }

    public emit<K extends keyof EmitEventMap, T extends EmitEventMap[K]>(name: K, message: T, socket?: Socket): void {
        if (!socket) {
            //@ts-ignore
            this._ws.emit(name, message);
            return;
        }

    }

    private _checkTokenValidity (socket: Socket) {
        clearTimeout(socket.checkValidity);
        socket.checkValidity = setTimeout(() => {
            try {
                const token = socket.token;
                jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
            } catch (e) {
                socket.emit("unauthenticated");

                this._checkDisconnect(socket);
            }
        }, Configs.getServerConfigs().jwtAccessExpiration * 1000);
    }

    private _checkDisconnect(socket: Socket) {
        clearTimeout(socket.checkDisconnect);
        socket.checkDisconnect = setTimeout(() => {
            try {
                const token = socket.token;
                jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
                
                if (socket.checkDisconnect) {
                    clearTimeout(socket.checkDisconnect);
                    delete socket.checkDisconnect;
                }
            } catch (e) {
                socket.disconnect();
            }
        }, this._recheckAuthenticationTime);
    }

}