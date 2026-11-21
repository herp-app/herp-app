import type { IPatchClient } from "herp-types";
import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import ContextResolver from "../../../resolvers/ContextResolver.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";

/**
 * @file Socket namespace `/context/*`: syncs a DataContext SharedDocument per context name. Holds
 * the client's `document-default` until the user is loaded, so a re-seed sent right on connect
 * still creates the room with the client's state.
 */

/**
 * Namespace for context SharedDocument sync under /context/*
 */
export default class ContextsNamespace extends NamespaceSocket {

    constructor(ws) {
        // document-default, which a client emits right on its connect, creates and joins the room.
        super(ws, /^\/context\/.*$/, { holdUntilReady: ["document-default"] });
    }

    protected _socket(socket: Socket) {
        const contextName = socket.nsp.name.replace(/\/context\//, '');

        if (!socket.User) {
            return;
        }

        let room: ReturnType<typeof ContextResolver.prototype.createContext> | null = null;

        // document-default triggers room creation and join.
        // Shared contexts use a fixed ID (same across tabs), unique contexts append socket.id.
        socket.on("document-default", (document) => {
            if (room) { return; } // already initialized

            const shared = document?.shared === true;
            const contextId = shared
                ? `${contextName}:${socket.User._hid.toString()}`
                : `${contextName}:${socket.User._hid.toString()}:${socket.id}`;

            room = ContextResolver.getInstance().createContext(contextId);
            try {
                // Client-supplied values — a schema reject must not escape the
                // socket handler.
                room.setInitialDocument({ ...document, owner: socket.User });
            } catch (error: unknown) {
                SystemLogMessageService.getInstance().logFromUnknownError(error);
            }

            room.join(socket.User).then(userDoc => {
                const initialDocument = userDoc.getDocument();
                socket.emit("document-init", { version: userDoc.version, document: initialDocument ?? {} });

                userDoc.onChange((patch) => {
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
                        // Patches are serialised inside the document; the
                        // client resyncs on its own when one produces no echo.
                        userDoc.patch(patch).catch((error: unknown) => {
                            SystemLogMessageService.getInstance().logFromUnknownError(error);
                        });
                    }
                });

                socket.on("sync-1", (clientStateHash) => {
                    if (userDoc.hasDocument()) {
                        if (userDoc.getStateHash() !== clientStateHash) {
                            socket.emit("sync-2", { version: userDoc.version, document: userDoc.getDocument() });
                        }
                    }
                });

                socket.on("presence-ping", () => {
                    userDoc.pingPresent();
                });

                socket.on("disconnect", async () => {
                    if (userDoc) {
                        userDoc.leave();
                    }

                    // A unique context belongs to this socket alone — nobody
                    // else will ever delete it. Shared ones live on while the
                    // namespace has sockets.
                    if (!shared || socket.nsp.sockets.size <= 0) {
                        room.delete();
                    }
                });
            }).catch((error: unknown) => {
                // The socket can never turn functional without its room — log
                // and drop it instead of leaving an unhandled rejection.
                SystemLogMessageService.getInstance().logFromUnknownError(error);
                socket.disconnect(true);
            });
        });
        this._releaseHeldEvents(socket);
    }
}
