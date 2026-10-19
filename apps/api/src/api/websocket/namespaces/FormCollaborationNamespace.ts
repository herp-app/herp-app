import type { FormCollaborationEventsClient, FormCollaborationEventsServer, IPatchClient, ISyncDocumentPresent } from "herp-types";
import type { ISyncDocumentServer } from "../../../system/sharedDocument/SharedDocumentInstance.js";
import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import PermissionError from "../../../system/permissions/PermissionError.js";

/**
 * @file Socket namespace `/formCollaboration/*`: live collaboration on one form (a record or a
 * workflow task) through a SharedDocument room resolved by FormCollaborationResolver. Holds the
 * client's `document-default` until the room is resolved, so a reconnecting client's re-seed is
 * not dropped before the listener exists. Several sockets of the same user (a phone and a desktop
 * on one task) share one SharedDocumentUser: a disconnect removes only its own socket's listeners,
 * and only the user's last socket leaves the document.
 */

/**
 * Form collaboration rooms under `/formCollaboration/*` (see the file comment).
 */
export default class FormCollaborationNamespace extends NamespaceSocket<FormCollaborationEventsServer, FormCollaborationEventsClient> {

    /** Open sockets per `<roomName>:<userHid>` — see the file comment. */
    private _participantCounts = new Map<string, number>();

    constructor(ws) {
        // A client re-seeds its room with document-default right on every (re)connect.
        super(ws, /^\/formCollaboration\/.*$/, { holdUntilReady: ["document-default"] });
    }


    protected _socket(socket: Socket) {
        const roomName = socket.nsp.name.replace(/\/formCollaboration\//, '');

        if (!socket.User) {
            return;
        }
        const participantKey = `${roomName}:${socket.User._hid.toString()}`;


        FormCollaborationResolver.getInstance().getCollaboration({
            collaborationId: roomName,
            user: socket.User,
        }).then((room) => {
            // first Room opener can send default document state. Server will use this as the starting point of single source of truth
            // you can still set document before on server side and then document-default will be ignored.
            // Registered before the join, and the document-default held since the connect released
            // right after: a fresh room (the previous one went with its last socket) then starts
            // from the client's re-seed — carried by document-init, or by the sync-2 that applying
            // it sends when the join was quicker.
            socket.on("document-default", (document) => {
                try {
                    // Client-supplied values — a schema reject must not
                    // escape the socket handler.
                    room.setInitialDocument(document);
                } catch (error: unknown) {
                    SystemLogMessageService.getInstance().logFromUnknownError(error);
                }
            });
            this._releaseHeldEvents(socket);

            return room.join(socket.User).then(userDoc => {
                this._participantCounts.set(participantKey, (this._participantCounts.get(participantKey) ?? 0) + 1);

                const initialDocument = userDoc.getDocument();
                socket.emit("document-init", {version: userDoc.version, document: initialDocument ?? {}});

                // Kept by reference: the user's other sockets share this userDoc, so a
                // disconnect takes off exactly these.
                const onChange = () => {
                    socket.emit("document-patch", userDoc.patchHistory[userDoc.patchHistory.length - 1]);
                };
                const onSync = (sync: ISyncDocumentServer) => {
                    socket.emit("sync-2", sync);
                };
                const onPresentChange = (users: ISyncDocumentPresent[]) => {
                    socket.emit("presence-update", users);
                };
                userDoc.onChange(onChange);
                userDoc.onSync(onSync);
                userDoc.onPresentChange(onPresentChange);

                userDoc.pingPresent();

                // Explicitly emit current presence to the joining socket.
                // The broadcast from pingPresent() may be lost due to a race condition:
                // the client's presence-update listener might not be registered yet.
                socket.emit("presence-update", room.presence);

                // Patch handling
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
                            socket.emit("sync-2", {version: userDoc.version, document: userDoc.getDocument()});
                        }
                    }
                });
        
                socket.on("presence-ping", () => {
                    userDoc.pingPresent();
                });
    
                socket.on("set-values", (values) => {
                    userDoc.setValues(values).catch((error: unknown) => {
                        SystemLogMessageService.getInstance().logFromUnknownError(error);
                    });
                });
        
                // Disconnecting
                socket.on("disconnect", async (reason, details) => {
                    userDoc.offChange(onChange);
                    userDoc.offSync(onSync);
                    userDoc.offPresentChange(onPresentChange);

                    const remaining = (this._participantCounts.get(participantKey) ?? 1) - 1;
                    if (remaining > 0) {
                        // Another device of the same user is still in the room — leaving
                        // now would cut it off from every patch until it reconnects.
                        this._participantCounts.set(participantKey, remaining);
                    } else {
                        this._participantCounts.delete(participantKey);
                        userDoc.leave();
                    }

                    // Check if document is without connection => remove
                    if (socket.nsp.sockets.size <= 0) {
                        // remove room data from memory
                        room.delete();
                    }

                });
            });
        }).catch((error: unknown) => {
            // Permission denied or an unresolvable room id — the socket can
            // never turn functional without its room, so drop it instead of
            // leaving an unhandled rejection. A refusal is an expected answer
            // and stays out of the log. Only this namespace is dropped: the
            // transport carries every other namespace of the browser tab too.
            if (!(error instanceof PermissionError)) {
                SystemLogMessageService.getInstance().logFromUnknownError(error);
            }
            socket.disconnect();
        });





    }

}