import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";

/**
 * Live workflow-job trace documents under /workflowJob/<jobId>.
 *
 * Read-only SharedDocument projection: the engine publishes persisted job
 * progress (JobDocumentService), clients never write — WorkflowJobDocument
 * rejects every client patch with a full resync. Joining requires the
 * Workflow read permission (checked in WorkflowResolver.joinJobDocument,
 * the same gate as the REST trace). Instances are lazy: created on the
 * first join, deleted when the last socket leaves the namespace.
 *
 * Several sockets of the SAME user (two browser tabs on one job) share one
 * SharedDocumentUser — the per-(job, user) refcount below makes sure only
 * the LAST socket's disconnect leaves the document; an earlier leave would
 * freeze the remaining tab's live view.
 */
export default class WorkflowJobsNamespace extends NamespaceSocket {

    /** Open sockets per `<jobId>:<userHid>` — see class comment. */
    private _observerCounts = new Map<string, number>();

    constructor(ws) {
        super(ws, /^\/workflowJob\/.*$/);
    }

    protected _socket(socket: Socket) {
        const jobId = socket.nsp.name.replace(/\/workflowJob\//, '');

        if (!socket.User) {
            return;
        }
        const observerKey = `${jobId}:${socket.User._hid.toString()}`;

        WorkflowResolver.getInstance().joinJobDocument(socket.User, jobId).then(({ room, userDoc }) => {
            this._observerCounts.set(observerKey, (this._observerCounts.get(observerKey) ?? 0) + 1);

            // NOTE: the shared client hook emits "document-default" on
            // connect — ignored here on purpose: the server hydrates the
            // document from the JobStore, clients never seed it. The
            // document-patch listener is defensive only — the trace view
            // never patches; a hand-crafted patch is rejected by
            // WorkflowJobDocument and answered with a resync.
            this._wireSharedDocumentSocket({
                socket, room, userDoc,
                onDisconnect: () => {
                    const remaining = (this._observerCounts.get(observerKey) ?? 1) - 1;
                    if (remaining > 0) {
                        // Another socket of the same user still observes the
                        // job — leaving now would freeze its live view.
                        this._observerCounts.set(observerKey, remaining);
                        return;
                    }
                    this._observerCounts.delete(observerKey);
                    userDoc.leave();

                    // Last observer gone: drop the projection from memory —
                    // the job itself lives in MongoDB, a later join
                    // re-hydrates.
                    if (socket.nsp.sockets.size <= 0) {
                        room.delete();
                    }
                },
            });
        }).catch((e) => {
            console.error(`[WorkflowJobsNamespace] join ${jobId} failed:`, e instanceof Error ? e.message : e);
            socket.disconnect(true);
        });
    }
}
