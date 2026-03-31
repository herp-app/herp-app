import type { IPatchClient } from "herp-types";
import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import ContextResolver from "../../../resolvers/ContextResolver.js";


/**
 * Namespace for context SharedDocument sync under /context/*
 */
export default class ContextsNamespace extends NamespaceSocket {

    constructor(ws) {
        super(ws, /^\/context\/.*$/);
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
            if (room) return; // already initialized

            const shared = document?.shared === true;
            const contextId = shared
                ? `${contextName}:${socket.User._hid.toString()}`
                : `${contextName}:${socket.User._hid.toString()}:${socket.id}`;

            room = ContextResolver.getInstance().createContext(contextId);
            room.setInitialDocument({ ...document, owner: socket.User });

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

                    if (userDoc.getDocument()) {
                        userDoc.patch(patch);
                    }
                });

                socket.on("sync-1", (clientStateHash) => {
                    if (userDoc.getDocument()) {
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

                    if (socket.nsp.sockets.size <= 0) {
                        room.delete();
                    }
                });
            }).catch((e) => {
                console.error("[ContextNamespace] join failed:", e);
                socket.disconnect(true);
            });
        });
    }
}
