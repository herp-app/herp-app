import type { EventListenerMap, IPatchClient, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { DefaultEventsMap } from "socket.io";
import type SharedDocumentInstance from "../../system/sharedDocument/SharedDocumentInstance.js";
import type SharedDocumentUser from "../../system/sharedDocument/SharedDocumentUser.js";
import { Socket, Server, Namespace } from "socket.io";
import jwt from "jsonwebtoken";
import * as Configs from '../../serverconfig/index.js';
import User from "../../system/user/User.js";
import UserService from "../../system/user/UserService.js";
import crypto from "crypto";

interface EventsMap {
    [event: string]: any;
}

/**
 * Abstract class for each namespace. Handles authentication for each namespace.
 *
 * @export
 * @abstract
 * @class NamespaceSocket
 */
export default abstract class NamespaceSocket<ListenerEventMap extends EventsMap = EventsMap, EmitEventMap extends EventsMap = EventsMap> {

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
            socket.signature = socket.handshake.auth.signature;


            if (socket.handshake.auth.token) {
                const token = socket.handshake.auth.token.replace("Bearer ", "");
                try {
                    await jwt.verify(token, Configs.getServerConfigs().jwtSecret);
    
                    await this._loadUser(socket, token);

                    this._checkTokenValidity(socket);
                } catch (e) {
                    // @ts-ignore
                    socket.emit("unauthenticated", []);
                    this._checkDisconnect(socket);
                }
            }

            if (socket.signature) {
                try {
                    await this._validateApiKey(socket);
                } catch (e) {
                    socket.disconnect();
                }
            }

            socket.use(async (event, next) => {
                if (event[0] === "update_token" || event[0] === "token") {
                    return next();
                }

                // When connection uses apiKey
                if (socket.signature) {
                    try {
                        await this._validateApiKey(socket);
                        return next();
                    } catch (e) {
                        socket.disconnect();
                    }
                }


                // When authenticate via jwt token
                try {
                    const token = socket.token.replace("Bearer ", "");
                    await jwt.verify(token, Configs.getServerConfigs().jwtSecret);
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

    /**
     * Standard wiring between one connected socket and a joined
     * SharedDocument user: init emit, patch/sync/presence fan-out, the
     * client-side patch/sync/presence listeners and the disconnect handling.
     * Extracted so namespaces exposing a shared document don't re-implement
     * the protocol (currently used by WorkflowJobsNamespace; migrating the
     * pre-existing FormCollaboration/Context namespaces is a follow-up —
     * they add custom behavior around several of these events).
     */
    protected _wireSharedDocumentSocket(args: {
        socket: Socket;
        room: SharedDocumentInstance;
        userDoc: SharedDocumentUser;
        /** Runs on disconnect INSTEAD of the default `userDoc.leave()` —
         *  e.g. to leave only when the user's last socket disconnected. */
        onDisconnect?: () => void | Promise<void>;
    }): void {
        const { socket, room, userDoc } = args;

        socket.emit("document-init", { version: userDoc.version, document: userDoc.getDocument() ?? {} });

        userDoc.onChange(() => {
            socket.emit("document-patch", userDoc.patchHistory[userDoc.patchHistory.length - 1]);
        });

        userDoc.onSync((sync) => {
            socket.emit("sync-2", sync);
        });

        userDoc.onPresentChange((users) => {
            socket.emit("presence-update", users);
        });

        userDoc.pingPresent();
        socket.emit("presence-update", room.presence);

        socket.on("document-patch", (patch: IPatchClient) => {
            if (!patch) {
                return;
            }
            if (userDoc.hasDocument()) {
                userDoc.patch(patch);
            }
        });

        socket.on("sync-1", (clientStateHash: string) => {
            if (userDoc.hasDocument()) {
                if (userDoc.getStateHash() !== clientStateHash) {
                    socket.emit("sync-2", { version: userDoc.version, document: userDoc.getDocument() });
                }
            }
        });

        socket.on("presence-ping", () => {
            userDoc.pingPresent();
        });

        socket.on("disconnect", () => {
            void (args.onDisconnect ?? (() => userDoc.leave()))();
        });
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
        socket.emit(name.toString(), message);
    }

    private _checkTokenValidity (socket: Socket) {
        clearTimeout(socket.checkValidity);
        socket.checkValidity = setTimeout(() => {
            try {
                const token = socket.token;
                jwt.verify(token.replace("Bearer ", ""), Configs.getServerConfigs().jwtSecret);
            } catch (e) {
                socket.emit("unauthenticated", []);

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

    /** An api-key signature stays verified this long before the key is read again. */
    private static readonly API_KEY_REVALIDATE_MS = 60_000;

    private async _validateApiKey(socket: Socket) {
        // The signature is bound to the socket, so verifying it — a key lookup
        // in the database with its user populated — on every message only
        // repeats the same result; once a minute catches a revoked key.
        if (socket.apiKeyValidUntil && socket.apiKeyValidUntil > Date.now()) {
            return;
        }
        await this._verifyApiKeySignature(socket);
        socket.apiKeyValidUntil = Date.now() + NamespaceSocket.API_KEY_REVALIDATE_MS;
    }

    private async _verifyApiKeySignature(socket: Socket) {
        if (!socket.signature) {
            return false;
        }

        let authorization = socket.signature;
        const scheme = 'signature';
        const prefix = authorization.substring(0, scheme.length).toLowerCase();
        if (prefix !== scheme) {
          throw new Error('Authorization Signature [params]');
        }
    
        authorization = authorization.substring(scheme.length).trim();
        const parts = authorization.split(',');
        let signatureParams: {algorithm?: string; headers?: string; keyid?: string, signature?: string; } = {};
        for (const part of parts) {
          const index = part.indexOf('="');
          const key = part.substring(0, index).toLowerCase();
          signatureParams[key] = part.substring(index + 2, part.length - 1);
        }

        const signingString = `(request-target): ${socket.nsp.name}\n`;

        // get secret
        const apiKeyData = await UserService.getInstance().getApiKeyData({keyId: signatureParams.keyid});
        if (!apiKeyData) {
            throw new Error('Authorization Signature [params]');
        }

        const algorithm = signatureParams.algorithm.split('-')[1];
        const hmac = crypto.createHmac(algorithm, apiKeyData.secret);
        hmac.update(signingString);

        /* Use double hmac to protect against timing attacks */
        let h1 = crypto.createHmac(algorithm, apiKeyData.secret);
        let h11 = h1.update(hmac.digest()).digest();
        let h2 = crypto.createHmac(algorithm, apiKeyData.secret);
        let h21 = h2.update(Buffer.from(signatureParams.signature, 'base64')).digest();
        
        if (!h11.equals(h21)) {
            throw new Error('Authorization Signature [params]');
        }
        
        socket.User = apiKeyData.user;
    }

}