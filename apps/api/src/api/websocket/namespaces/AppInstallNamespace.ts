import NamespaceSocket from "../NamespaceSocket.js";
import { Socket } from "socket.io";
import { CORE_APP_HID } from "herp-types";
import AppResolver from "../../../resolvers/AppResolver.js";
import CoreUpdateResolver from "../../../resolvers/CoreUpdateResolver.js";

/**
 * Live app-installation documents under /serviceInstall/<appHid>.
 *
 * Read-only SharedDocument projection: the installation publishes its progress, clients never write
 * — AppInstallDocument rejects every client patch with a full resync. Joining requires the
 * install permission, the same gate as triggering one (checked in
 * AppResolver.joinInstallDocument). Instances are lazy: created on the first join, dropped
 * when the last socket leaves — the run itself survives in the app, so a later join re-hydrates.
 *
 * Several sockets of the SAME user (two tabs on one app) share one SharedDocumentUser, so the
 * per-(app, user) refcount below makes sure only the last disconnect leaves the document; an
 * earlier leave would freeze the remaining tab's live view.
 */
export default class AppInstallNamespace extends NamespaceSocket {

    /** Open sockets per `<appHid>:<userHid>` — see class comment. */
    private _observerCounts = new Map<string, number>();

    constructor(ws) {
        super(ws, /^\/serviceInstall\/.*$/);
    }

    protected _socket(socket: Socket) {
        const appHid = socket.nsp.name.replace(/\/serviceInstall\//, '');

        if (!socket.User) {
            return;
        }
        const observerKey = `${appHid}:${socket.User._hid.toString()}`;

        // The core's own update run lives under the reserved core hid and is gated by the System
        // permission — an app admin does not silently get to watch (or infer) core updates.
        const join = appHid === CORE_APP_HID
            ? CoreUpdateResolver.getInstance().joinInstallDocument(socket.User)
            : AppResolver.getInstance().joinInstallDocument(socket.User, appHid);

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
            console.error(`[AppInstallNamespace] join ${appHid} failed:`, e instanceof Error ? e.message : e);
            socket.disconnect(true);
        });
    }
}
