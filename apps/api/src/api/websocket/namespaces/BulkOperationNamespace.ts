import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import ContentResolver from "../../../resolvers/ContentResolver.js";

/**
 * Live bulk-operation documents under /bulkOperation/<runId>.
 *
 * Read-only SharedDocument projection like the app-install one: the run publishes its
 * progress, clients never write — BulkOperationDocument rejects every client patch with a
 * full resync. Joining requires the bulk permission on the run's entity, the same gate as
 * starting one (checked in ContentResolver.joinBulkOperationDocument). Instances are lazy:
 * created on the first join, dropped when the last socket leaves — the run state itself is
 * kept, so a later join re-hydrates.
 *
 * Several sockets of the SAME user share one SharedDocumentUser, so the per-(run, user)
 * refcount makes sure only the last disconnect leaves the document.
 */
export default class BulkOperationNamespace extends NamespaceSocket {

    /** Open sockets per `<runId>:<userHid>` — see class comment. */
    private _observerCounts = new Map<string, number>();

    constructor(ws) {
        super(ws, /^\/bulkOperation\/.*$/);
    }

    protected _socket(socket: Socket) {
        const runId = socket.nsp.name.replace(/\/bulkOperation\//, '');

        if (!socket.User) {
            return;
        }
        const observerKey = `${runId}:${socket.User._hid.toString()}`;

        ContentResolver.getInstance().joinBulkOperationDocument(socket.User, runId).then(({ room, userDoc }) => {
            this._observerCounts.set(observerKey, (this._observerCounts.get(observerKey) ?? 0) + 1);

            this._wireSharedDocumentSocket({
                socket, room, userDoc,
                onDisconnect: () => {
                    const remaining = (this._observerCounts.get(observerKey) ?? 1) - 1;
                    if (remaining > 0) {
                        this._observerCounts.set(observerKey, remaining);
                        return;
                    }
                    this._observerCounts.delete(observerKey);
                    userDoc.leave();

                    if (socket.nsp.sockets.size <= 0) {
                        room.delete();
                    }
                },
            });
        }).catch((e) => {
            console.error(`[BulkOperationNamespace] join ${runId} failed:`, e instanceof Error ? e.message : e);
            socket.disconnect(true);
        });
    }
}
