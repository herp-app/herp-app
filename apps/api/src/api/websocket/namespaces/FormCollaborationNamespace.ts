import NamespaceSocket from "../NamespaceSocket";
import { Socket } from "socket.io";
import { IUser } from "herp-types";
import SharedDocumentInstance from "../../../resolvers/sharedDocument/SharedDocumentInstance";
import FormCollaboration2Schema from "../../../system/formsCollaboration2/FormCollaboration2Schema";

type  TestEventsClient = {
    "document-default": { document: any };
    "sync-1": string;
    "document-patch": IPatchClient;
    "presence-update": IRoomData["presence"];
};

type  TestEventServer = {
    "presence-ping": {};
    "document-init": any;
    "document-patch": IPatchServer;
    "sync-2": { version: number; document: any };
};

interface IRoomData {
    id: string;
    document: any;
    version: number;
    patchHistory: IPatchServer[];
    presence: {user: IUser, lastSeen: Date}[];
    clearPresenceInterval?: NodeJS.Timeout;
}

// Shared Types
interface IPatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

interface IPatchServer {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}

/**
 * Class to send herp system Tests over the socket server under the /tests namespace
 *
 * @export
 * @class TestNamespace
 * @extends {NamespaceSocket}
 */
export default class FormCollaborationNamespace extends NamespaceSocket<TestEventServer, TestEventsClient> {
    private _rooms: Map<string, SharedDocumentInstance> = new Map();
    private _schema: FormCollaboration2Schema = new FormCollaboration2Schema();

    constructor(ws) {
        super(ws, /^\/formCollaboration\/.*$/);
    }

    private _getRoom(roomName: string): SharedDocumentInstance {
        if (this._rooms.has(roomName)) {
            return this._rooms.get(roomName);
        } else {
            const newRoom = new SharedDocumentInstance(roomName, this._schema);
            this._rooms.set(roomName, newRoom);
            return newRoom;
        }
    }

    protected _socket(socket: Socket) {
        const roomName = socket.nsp.name.replace(/\/formCollaboration\//, '');

        let room = this._getRoom(roomName);

        if (!socket.User) {
            return;
        }


        const userDoc = room.join(socket.User);
        const initialDocument = userDoc.getDocument();
        socket.emit("document-init", {version: userDoc.version, document: initialDocument ?? {}});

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


        // first Room opener can send default document state. Server will use this as the starting point of single source of truth
        // you can still set document before on server side and then document-default will be ignored.
        socket.on("document-default", (document) => {
            room.setInitialDocument(document);
        });


        // Patch handling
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
                    socket.emit("sync-2", {version: userDoc.version, document: userDoc.getDocument()});
                }
            }
        });

        socket.on("presence-ping", () => {
            userDoc.pingPresent();
        });

        // Disconnecting
        socket.on("disconnect", async (reason, details) => {
            if (userDoc) {
                userDoc.leave();
            }

            // Check if document is without connection => remove
            if (socket.nsp.sockets.size <= 0) {
                // remove room data from memory
                room.delete();
                this._rooms.delete(roomName);
            }
            
        });
    }

}