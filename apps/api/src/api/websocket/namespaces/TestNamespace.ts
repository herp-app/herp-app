import NamespaceSocket from "../NamespaceSocket";
import * as jsonpatch from "fast-json-patch";
import { createHash } from "crypto";
import { Namespace, Socket } from "socket.io";
import { IUser } from "herp-types/src/dataTypes";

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
export default class TestNamespace extends NamespaceSocket<TestEventServer, TestEventsClient> {

    private _rooms: Map<string, IRoomData> = new Map();
    private readonly _maxHistory = 100;

    constructor(ws) {
        super(ws, /^\/formCollab\/.*$/);
    }

    private _getRoom(roomName: string): IRoomData {
        if (this._rooms.has(roomName)) {
            return this._rooms.get(roomName);
        } else {
            const newRoom: IRoomData = { 
                id: roomName, 
                document: undefined,
                version: 0,
                patchHistory: [],
                presence: [],
                clearPresenceInterval: setInterval(() => {
                    this._cleanPresence(newRoom,);
                }, 4000),
            };
            this._rooms.set(roomName, newRoom);
            return newRoom;
        }
    }

    protected _socket(socket: Socket) {
        
        const roomName = socket.nsp.name.replace(/\/formCollab\//, '');
        let room = this._getRoom(roomName);
        this._setPresence(socket, room);

        socket.emit("document-init", {version: room.version, document: room.document ?? {}});
        if (room.document) {
        }

        // first Room opener can send default document state. Server will use this as the starting point of single source of truth
        // you can still set document before on server side and then document-default will be ignored.
        socket.on("document-default", (document) => {
            const room = this._getRoom(roomName);
            if (!room.document) {
                room.document = document;
                room.version = 0;
                this._rooms.set(roomName, room);
            } else {
                socket.emit("document-init", {version: room.version, document: room.document ?? {}});
            }
            this._setPresence(socket, room);
        });

        // Patch handling
        socket.on("document-patch", (patch: IPatchClient) => {
            if (!patch) {
                return;
            }

            const room = this._getRoom(roomName);
            if (room.document) {
                if (patch.fromVersion !== room.version) {
                    this._patchSync(socket, patch, room);
                    return;
                  }

                jsonpatch.applyPatch(room.document, patch.operations);
                room.patchHistory.push({
                    operations: patch.operations,
                    fromVersion: room.version,
                    toVersion: room.version + 1,
                    integrityCheck: this._getStateHash(room),
                });
                room.version++;

                if (room.patchHistory.length > this._maxHistory) {
                    room.patchHistory.shift();
                }

                console.log("New State", room.document);
                this._rooms.set(roomName, room);

            
                // Broadcast the patch to all other clients
                socket.broadcast.emit("document-patch", room.patchHistory[room.patchHistory.length - 1]);
            }
        });

        socket.on("sync-1", (clientStateHash) => {
            const room = this._getRoom(roomName);

            if (room.document) {
                if (this._getStateHash(room) != clientStateHash) {
                    socket.emit("sync-2", {version: room.version, document: room.document});
                }
            }
        });

        socket.on("presence-ping", () => {
            const room = this._getRoom(roomName);
            this._setPresence(socket, room);
        });

        // Disconnecting
        socket.on("disconnect", async (reason, details) => {
            // Remove User from presence.
            const room = this._getRoom(roomName);
            this._removeFromPresence(socket, room);

            // Check if document is without connection => remove
            if (socket.nsp.sockets.size <= 0) {
                // remove room data from memory
                clearInterval(room.clearPresenceInterval);
                this._rooms.delete(roomName);
            }
            
        });
    }

    private _setPresence(socket: Socket, room: IRoomData, sendUpdate: boolean = false) {
        if (!socket.User) {
            return;
        }

        const alreadyPresentIndex = room.presence.findIndex((p) => p.user._hid === socket.User._hid.toString());

        if (alreadyPresentIndex < 0) {
            room.presence.push({
               user: socket.User.getValuesSave() as IUser,
               lastSeen: new Date(),
            });
            this._rooms.set(room.id, room);
            socket.nsp.emit("presence-update", room.presence);
        } else {
            room.presence[alreadyPresentIndex].lastSeen = new Date();
            this._rooms.set(room.id, room);
            if (sendUpdate) {
                socket.emit("presence-update", room.presence);
            }
        }
        
    }

    private _removeFromPresence(socket: Socket, room: IRoomData) {
        if (!socket.User) {
            return;
        }

        const alreadyPresentIndex = room.presence.findIndex((p) => p.user._hid === socket.User._hid.toString());

        if (alreadyPresentIndex >= 0) {
            room.presence.splice(alreadyPresentIndex);
        }
        this._rooms.set(room.id, room);
        socket.nsp.emit("presence-update", room.presence);
    }

    private _cleanPresence(roomData: IRoomData) {
        const room = this._getRoom(roomData.id);
        for (const [presenceIndex, presenceData] of room.presence.entries()) {
            if (Date.now() - presenceData.lastSeen.getTime() >= 10 * 1000 ) {
                room.presence.splice(presenceIndex);
            }
        }

        //@ts-ignore
        this._ws.children.forEach((value: Namespace) => {
            if (value.name === "/formCollab/" + room.id) {
                value.emit("presence-update", room.presence);
            }
        });
    }

    private _patchSync(socket: Socket, patch: IPatchClient, room: IRoomData) {
        if (patch.fromVersion === room.version) {
            // Client is already up to date
            return;
          }
      
          const missingPatches = room.patchHistory.filter(p => p.fromVersion >= patch.fromVersion);
          const hasFullHistory = missingPatches.length > 0;
      
          if (hasFullHistory) {
            for (const patch of missingPatches) {
                socket.emit("document-patch", patch);
            }
          } else {
            socket.emit("sync-2", {version: room.version, document: room.document});
          }
    }

    private _getStateHash(room: IRoomData): string {
        return createHash("sha256").update(JSON.stringify(room.document)).digest("hex").toString()
    }
}