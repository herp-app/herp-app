import type { EventListenerMap, IPatchClient, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { DefaultEventsMap } from "socket.io";
import type SharedDocumentInstance from "../../system/sharedDocument/SharedDocumentInstance.js";
import type SharedDocumentUser from "../../system/sharedDocument/SharedDocumentUser.js";
import { Socket, Server, Namespace } from "socket.io";
import * as Configs from '../../serverconfig/index.js';
import User from "../../system/user/User.js";
import UserService from "../../system/user/UserService.js";
import SystemLogMessageService from "../../system/systemLogMessages/SystemLogMessageService.js";
import crypto from "crypto";

/**
 * @file Base class of every socket.io namespace: matches the namespace path, authenticates each
 * socket (handshake access token or api-key signature, revalidated while connected, refreshed via
 * `update_token`), wires the SharedDocument protocol (`document-init`, `document-patch`, sync)
 * for namespaces that host rooms, and can hold a namespace's early client events (`holdUntilReady`)
 * until the namespace has loaded the user and joined the room, so a message sent right on connect
 * is not lost. A client change dropped because it came before the room's listeners goes into the
 * system log, once per socket.
 */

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



    /** Client events held from the connect until the namespace is ready for them (see _holdEarlyEvents). */
    private _holdUntilReady: readonly string[];

    /** Per socket: whether its held events were released, and their continuations until then. */
    private _heldEvents = new WeakMap<Socket, { released: boolean; queue: Array<() => void> }>();

    /**
     * @param options.holdUntilReady client events this namespace listens to only after an
     *  asynchronous setup (the user load, a room join); see _holdEarlyEvents.
     */
    constructor(
        ws: Server<EventListenerMap<ListenerEventMap & ISocketEventsClient>, EventListenerMap<EmitEventMap & ISocketEventsServer>>,
        namespace: string | RegExp,
        options: { holdUntilReady?: readonly string[] } = {},
    ) {
        this._namespace = namespace;
        this._holdUntilReady = options.holdUntilReady ?? [];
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

            // First in the chain, so it sees the client's events in their arrival order.
            const reportDroppedEvent = this._watchDroppedEvents(socket);

            // Registered before anything is awaited: a client emits right on its connect, and an
            // event that arrives while the user still loads has to pass the same check as any
            // later one (socket.io runs the middleware registered at the event's arrival).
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
                    const userId = this._verifyAccessToken(socket.token);
                    await this._loadUser(socket, userId);
                    if (this._staleUsers.has(socket)) {
                        await this._reloadUser(socket, userId);
                    }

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

            this._holdEarlyEvents(socket);
            // Last: an event reaches it when socket.io is about to dispatch it.
            socket.use(reportDroppedEvent);

            if (socket.handshake.auth.token) {
                try {
                    await this._loadUser(socket, this._verifyAccessToken(socket.handshake.auth.token));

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
                    this._watchApiKey(socket);
                } catch (e) {
                    socket.disconnect();
                }
            }

            // @ts-ignore
            socket.on("update_token", (token: string) => this._acceptToken(socket, token));

            // @ts-ignore
            socket.on("token", (token: string) => this._acceptToken(socket, token));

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

    /** Held events beyond this many per socket are dropped, as they were before holding existed. */
    private static readonly MAX_HELD_EVENTS = 16;

    /**
     * Holds the namespace's `holdUntilReady` events from the connect until _releaseHeldEvents.
     *
     * A client emits right on its connect (a SharedDocument client re-seeds its room with
     * `document-default`), but a namespace registers its listeners only after the user loaded, or
     * after joining a room. socket.io drops an event that finds no listener, so such an early
     * event would be lost — and with it, after a reconnect, the only copy of what the client typed.
     * Held events pass the authentication middleware first and are dispatched in their order once
     * released; a socket that is never released (no user, a refused join) drops them when it
     * disconnects.
     */
    private _holdEarlyEvents(socket: Socket): void {
        if (this._holdUntilReady.length === 0) {
            return;
        }
        const state: { released: boolean; queue: Array<() => void> } = { released: false, queue: [] };
        this._heldEvents.set(socket, state);

        socket.use((event, next) => {
            if (state.released || !this._holdUntilReady.includes(String(event[0]))) {
                return next();
            }
            if (state.queue.length < NamespaceSocket.MAX_HELD_EVENTS) {
                state.queue.push(() => next());
            }
        });
        socket.on("disconnect", () => {
            state.released = true;
            state.queue = [];
        });
    }

    /**
     * Dispatches the events held since the connect (see _holdEarlyEvents) and lets later ones
     * through directly. A namespace calls it once its listeners for those events are registered.
     */
    protected _releaseHeldEvents(socket: Socket): void {
        const state = this._heldEvents.get(socket);
        if (!state || state.released) {
            return;
        }
        state.released = true;
        for (const next of state.queue.splice(0)) {
            next();
        }
    }

    /**
     * Makes a lost client change visible: the first one on a socket goes into the system log
     * (Logs page, not shown to users), naming the namespace and the event. A namespace listens to
     * `document-patch` and `set-values` only once its room is joined; socket.io drops one that
     * arrives earlier without a trace. Not reported, because nothing is lost:
     * - a patch that arrived before the socket's `document-default` — the client re-seeds the room
     *   right on its connect with its optimistic document, which carries every patch it sent before;
     * - an early `sync-1` or `presence-ping` — the join's `document-init` and presence ping
     *   supersede them;
     * - an event that is still held (see _holdEarlyEvents) or answered with `unauthenticated` (no
     *   user yet; the client sends it again).
     * Only observes: every event goes on as before. Registers the arrival-order middleware and
     * returns the one the caller registers last, where an event is about to be dispatched.
     */
    private _watchDroppedEvents(socket: Socket): Parameters<Socket["use"]>[0] {
        let seeded = false;
        let reported = false;
        /** The patches (socket.io's event arrays) that arrived after the room seed. */
        const afterSeed = new WeakSet<unknown[]>();

        socket.use((event, next) => {
            if (event[0] === "document-default") {
                seeded = true;
            } else if (seeded && event[0] === "document-patch") {
                afterSeed.add(event);
            }
            next();
        });

        return (event, next) => {
            const name = String(event[0]);
            const lost = name === "set-values" || (name === "document-patch" && afterSeed.has(event));
            if (!reported && lost && socket.User && !socket.disconnected && socket.listenerCount(name) === 0) {
                reported = true;
                SystemLogMessageService.getInstance().log({
                    message: `Socket namespace ${socket.nsp.name}: the client sent "${name}" before the namespace listened to it (its room was not joined yet), so it was dropped and the client's change is lost. Further drops on this socket are not reported.`,
                    variant: "warning",
                    source: "server",
                    category: "administration",
                    readableOnUi: false,
                });
            }
            next();
        };
    }

    /**
     * Standard wiring between one connected socket and a joined
     * SharedDocument user: init emit, patch/sync/presence fan-out, the
     * client-side patch/sync/presence listeners and the disconnect handling.
     * It lives here so namespaces that expose a shared document do not
     * build the protocol again. The workflow job, bulk operation and app
     * install namespaces use it. The older FormCollaboration and Context
     * namespaces do not use it yet, because they add custom behavior around
     * several of these events.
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

    /**
     * The id of the user an access token names. The token (with or without its `Bearer ` prefix) is
     * checked through UserService.verifyAccessToken, as REST checks it: signature, expiry and the
     * `access` claim. Throws for anything else — a refresh token included, and an embedded token,
     * which is bound to one app's api (`sid`) and signs no socket in.
     */
    private _verifyAccessToken(token: unknown): string {
        const raw = typeof token === "string" ? token.replace("Bearer ", "") : "";
        const claims = UserService.getInstance().verifyAccessToken(raw);
        if (claims.sid) {
            throw new Error("unauthorized");
        }
        return claims.id;
    }

    /**
     * Loads the user a verified token names onto the socket. `reload` replaces a user already
     * there: a refreshed token names the user afresh (role changes apply from the next refresh on,
     * and a different account signed in on the same client takes over the socket).
     */
    protected async _loadUser(socket: Socket, userId: string, options: { reload?: boolean } = {}) {
        if (!socket.User || options.reload) {
            socket.User = await UserService.getInstance().getUserById(userId);
        }
    }

    /**
     * A token the client sends after the handshake (`update_token` after the access-token refresh,
     * `token` after a reconnect). An invalid one ends the connection. A valid one also (re)loads the
     * socket's user: a socket whose handshake token had already expired has no user yet, and the
     * namespaces that deliver only to an authenticated socket (`/events`, `/system-log-messages`)
     * would otherwise stay silent for its whole lifetime.
     */
    private async _acceptToken(socket: Socket, token: string): Promise<void> {
        let userId: string;
        try {
            userId = this._verifyAccessToken(token);
        } catch (e) {
            socket.disconnect();
            return;
        }
        socket.token = token;

        // Add a check reauthenticate after validity
        this._checkTokenValidity(socket);

        await this._reloadUser(socket, userId);
    }

    /** Sockets whose user could not be reloaded after a token refresh (see _reloadUser). */
    private _staleUsers = new WeakSet<Socket>();

    /**
     * Loads the user afresh. A load that fails right now (database unavailable) leaves the socket
     * with the user it has and marks it, so the next inbound event tries again — at the latest the
     * next refresh does; a successful load clears the mark.
     */
    private async _reloadUser(socket: Socket, userId: string): Promise<void> {
        try {
            await this._loadUser(socket, userId, { reload: true });
            this._staleUsers.delete(socket);
        } catch (e) {
            this._staleUsers.add(socket);
        }
    }

    /**
     * A socket signed with an api key is verified again when the client sends something. The
     * namespaces that push on their own (`/events`, `/system-log-messages`) would otherwise keep
     * delivering to a socket whose key was revoked after it connected, so the key is also checked
     * in the background, and the connection of a key that no longer verifies ends.
     */
    private _watchApiKey(socket: Socket): void {
        if (socket.disconnected) {
            return;
        }
        const timer = setInterval(() => {
            socket.apiKeyValidUntil = 0;
            this._validateApiKey(socket).catch(() => {
                clearInterval(timer);
                socket.disconnect();
            });
        }, NamespaceSocket.API_KEY_REVALIDATE_MS);
        timer.unref();
        socket.on("disconnect", () => clearInterval(timer));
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
                this._verifyAccessToken(socket.token);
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
                this._verifyAccessToken(socket.token);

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