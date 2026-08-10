import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import { CORE_SERVICE_HID } from "herp-types";
import MicroserviceResolver from "../../../resolvers/MicroserviceResolver.js";
import CoreUpdateResolver from "../../../resolvers/CoreUpdateResolver.js";

/**
 * Live service-installation documents under /serviceInstall/<microserviceHid>.
 *
 * Read-only SharedDocument projection: the installation publishes its progress, clients never write
 * — ServiceInstallDocument rejects every client patch with a full resync. Joining requires the
 * install permission, the same gate as triggering one (checked in
 * MicroserviceResolver.joinInstallDocument). Instances are lazy: created on the first join, dropped
 * when the last socket leaves — the run itself survives in the service, so a later join re-hydrates.
 *
 * Several sockets of the SAME user (two tabs on one service) share one SharedDocumentUser, so the
 * per-(service, user) refcount below makes sure only the last disconnect leaves the document; an
 * earlier leave would freeze the remaining tab's live view.
 */
export default class ServiceInstallNamespace extends NamespaceSocket {

    /** Open sockets per `<serviceHid>:<userHid>` — see class comment. */
    private _observerCounts = new Map<string, number>();

    constructor(ws) {
        super(ws, /^\/serviceInstall\/.*$/);
    }

    protected _socket(socket: Socket) {
        const serviceHid = socket.nsp.name.replace(/\/serviceInstall\//, '');

        if (!socket.User) {
            return;
        }
        const observerKey = `${serviceHid}:${socket.User._hid.toString()}`;

        // The core's own update run lives under the reserved core hid and is gated by the System
        // permission — a service admin does not silently get to watch (or infer) core updates.
        const join = serviceHid === CORE_SERVICE_HID
            ? CoreUpdateResolver.getInstance().joinInstallDocument(socket.User)
            : MicroserviceResolver.getInstance().joinInstallDocument(socket.User, serviceHid);

        join.then(({ room, userDoc }) => {
            this._observerCounts.set(observerKey, (this._observerCounts.get(observerKey) ?? 0) + 1);

            this._wireSharedDocumentSocket({
                socket, room, userDoc,
                onDisconnect: () => {
                    const remaining = (this._observerCounts.get(observerKey) ?? 1) - 1;
                    if (remaining > 0) {
                        // Another socket of the same user still watches — leaving now would freeze
                        // its live view.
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
            console.error(`[ServiceInstallNamespace] join ${serviceHid} failed:`, e instanceof Error ? e.message : e);
            socket.disconnect(true);
        });
    }
}
