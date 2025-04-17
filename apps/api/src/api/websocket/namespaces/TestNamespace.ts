import NamespaceSocket from "../NamespaceSocket";
import * as jsonpatch from "fast-json-patch";
import { createHash } from "crypto";
import { Socket } from "socket.io";

type  TestEventsClient = {
    "document-default": { document: any };
    "sync-1": string;
    "document-patch": PatchClient;
};

type  TestEventServer = {
    "document-init": any;
    "document-patch": PatchServer;
    "sync-2": { version: number; document: any };
};

interface RoomData {
    id: string;
    document: any;
    version: number;
    patchHistory: PatchServer[];
}

// Shared Types
interface PatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

interface PatchServer {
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

    private _rooms: Map<string, RoomData> = new Map();
    private readonly _maxHistory = 100;

    constructor(ws) {
        super(ws, /^\/formCollab\/.*$/);
    }

    private _getRoom(roomName: string): RoomData {
        if (this._rooms.has(roomName)) {
            return this._rooms.get(roomName);
        } else {
            const newRoom: RoomData = { 
                id: roomName, 
                document: undefined,
                version: 0,
                patchHistory: [],
            };
            this._rooms.set(roomName, newRoom);
            return newRoom;
        }
    }

    protected _socket(socket: Socket) {


        const roomName = socket.nsp.name.replace(/\/formCollab\//, '');
        let room = this._getRoom(roomName);

        if (room.document) {
            socket.emit("document-init", {version: room.version, document: room.document});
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
                socket.emit("document-init", {version: room.version, document: room.document});
            }
        });


        // Patch handling
        socket.on("document-patch", (patch: PatchClient) => {
            const room = this._getRoom(roomName);
            if (room.document) {
                if (patch.fromVersion !== room.version) {
                    console.warn('Patch version mismatch');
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
    }

    private _patchSync(socket: Socket, patch: PatchClient, room: RoomData) {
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

    private _getStateHash(room: RoomData): string {
        return createHash("sha256").update(JSON.stringify(room.document)).digest("hex").toString()
    }
}