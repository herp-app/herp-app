import { Socket } from "socket.io-client";
import HerpConnect from "../HerpConnect.js";
import crypto from "crypto";
import { IPatchServer, ISyncDocumentPresent } from "herp-types";
import { compare, applyPatch, Operation } from "fast-json-patch/index.mjs";
import { randomUuid, stableStringify } from "herp-types/utils";


type SharedDocumentOptions = {
    presence: boolean;
    presencePing: boolean;
    leaveWhenAlone: boolean;
}

/** One unacknowledged local patch, in send order. */
type PendingPatch = {
    id: string;
    fromVersion: number;
    toVersion: number;
    operations: Operation[];
    ts: number;
}

// Liveness backstop: force a full resync rather than let the queue grow without
// bound when the head is never acknowledged. Generous — the primary recovery is
// the server's nack-on-reject.
const PENDING_MAX = 64;
const PENDING_STALE_MS = 10000;

export default class SharedDocument<F = unknown> {

    protected _socket: Socket;

    // Reconciler state:
    //   _ack        — last server-acknowledged document
    //   _ackVersion — its version
    //   _pending    — FIFO of unacknowledged local patches
    //   _view       — apply(_ack, all pending) — what document/onChange expose
    protected _ack: F;
    protected _view: F;
    private _ackVersion: number = 0;
    private _pending: PendingPatch[] = [];
    private _resyncRequested: boolean = false;

    protected _presence: ISyncDocumentPresent[] = [];
    private _presencePing: NodeJS.Timeout;
    private _isLeft: boolean = false;
    protected _options: SharedDocumentOptions = {
        presence: true,
        presencePing: true,
        leaveWhenAlone: true,
    };

    // wait x update calls. when empty run leave logic
    static _waitAloneUpdateCalls: number = 5;
    private _aloneUpdateCalls: number = 0;

    private _callbacks: {
        onChange: Array<(document: F) => void>;
        onLeave: Array<(document: F) => void>;
        onPresenceChange: Array<(users: ISyncDocumentPresent[]) => void>;
    } = {
        onChange: [],
        onLeave: [],
        onPresenceChange: [],
    }

    // Socket event handler references for cleanup
    private _socketHandlers: Record<string, (...args: any[]) => void> = {};


    get document(): F {
        return structuredClone(this._view);
    }

    get version(): number {
        return this._ackVersion + this._pending.length;
    }

    get presence(): ISyncDocumentPresent[] {
        return this._presence;
    }

    get isLeft(): boolean {
        return this._isLeft;
    }


    constructor(private _namespace: string, private _connector: HerpConnect, options?: Partial<SharedDocumentOptions>) {
        this._socket = this._connector.websocket.connect(this._namespace);
        this._options = {
            ...this._options,
            ...options,
        }

        // document-init and sync-2 both reset to authoritative server state.
        // Clearing pending is a deliberate loss point for un-acked local edits
        // that never reached the server.
        const applyServerState = ({version, document}: {version: number, document: F}) => {
            if (this._isLeft) return;
            this._ack = structuredClone(document);
            this._ackVersion = version;
            this._pending = [];
            this._view = structuredClone(document);
            this._resyncRequested = false;

            this._notifyChange();
        };

        this._socketHandlers["document-init"] = applyServerState;
        this._socketHandlers["sync-2"] = applyServerState;

        this._socketHandlers["document-patch"] = (patch: IPatchServer) => {
            if (this._isLeft || !this._view) return;

            const pending = this._pending;

            // Liveness: a head that has sat unacknowledged too long is stuck.
            if (pending.length > 0 && Date.now() - pending[0].ts > PENDING_STALE_MS) {
                this._forcedResync();
                return;
            }

            // Own echo — version/FIFO is the correctness floor, the id is a
            // preferred, timing-independent discriminator when present.
            const isOwnEcho =
                pending.length > 0 && (
                    (patch.id != null && patch.id === pending[0].id) ||
                    (patch.fromVersion === this._ackVersion && patch.toVersion === this._ackVersion + 1)
                );

            if (isOwnEcho) {
                let newAck: F;
                try {
                    // Adopt the server's own (schema-normalised, permission-filtered)
                    // ops — this is what makes normalisation exact.
                    newAck = this._apply(this._ack, patch.operations);
                } catch (e) {
                    this._forcedResync();
                    return;
                }
                this._ack = newAck;
                this._ackVersion = patch.toVersion;
                pending.shift();

                let newView: F;
                try {
                    newView = this._apply(this._ack, this._flatten());
                } catch (e) {
                    this._forcedResync();
                    return;
                }

                if (pending.length === 0 && this._hashState(this._ack) !== patch.integrityCheck) {
                    this._forcedResync();
                    return;
                }

                const changed = stableStringify(newView) !== stableStringify(this._view);
                this._view = newView;
                if (changed) this._notifyChange();
                return;
            }

            // Foreign patch while we hold pending: the server consumed our head
            // slot, our head is doomed and a corrective sync-2 is already inbound
            // in socket order. Do nothing.
            if (pending.length > 0) {
                return;
            }

            // Already applied / stale duplicate — silently ignore.
            if (patch.toVersion <= this._ackVersion) {
                return;
            }

            // Foreign patch with an empty queue: apply if it sits on our baseline.
            if (patch.fromVersion === this._ackVersion) {
                let newAck: F;
                try {
                    newAck = this._apply(this._ack, patch.operations);
                } catch (e) {
                    this._forcedResync();
                    return;
                }
                if (this._hashState(newAck) !== patch.integrityCheck) {
                    this._forcedResync();
                    return;
                }
                this._ack = newAck;
                this._ackVersion = patch.toVersion;
                this._view = newAck;
                this._notifyChange();
                return;
            }

            // Behind or ahead of the server — recover.
            this._forcedResync();
        };

        this._socketHandlers["presence-update"] = (present: ISyncDocumentPresent[]) => {
            if (this._isLeft) return;
            this._presence = present;
            for (const cb of this._callbacks.onPresenceChange) {
                cb(this._presence);
            }

            // leaveWhenAlone functionality
            if (this._options.leaveWhenAlone) {
                if (present.length > 1) {
                    // Reset counter when other users are present
                    this._aloneUpdateCalls = 0;
                } else {
                    this._aloneUpdateCalls++;
                    if (this._aloneUpdateCalls > SharedDocument._waitAloneUpdateCalls) {
                        this.leave();
                    }
                }
            }

        };

        // Register all handlers
        for (const [event, handler] of Object.entries(this._socketHandlers)) {
            this._socket.on(event, handler as any);
        }

        if (this._options.presencePing) {
            this._presencePing = setInterval(() => {
                this._socket.emit("presence-ping");
            }, 5000);
        }
    }

    private _hashState = (document: unknown): string => {
        const json = stableStringify(document);
        return crypto.createHash("sha256").update(json).digest("hex");
    };

    private _apply(doc: F, ops: Operation[]): F {
        return applyPatch(structuredClone(doc), ops).newDocument as F;
    }

    private _flatten(): Operation[] {
        return this._pending.flatMap(p => p.operations);
    }

    private _notifyChange() {
        for (const cb of this._callbacks.onChange) {
            cb(this._view);
        }
    }

    // Forced recovery: an unconditional resync. The "" sentinel never equals the
    // server's real state hash, so sync-2 is guaranteed with no protocol change.
    private _forcedResync() {
        if (this._resyncRequested) return;
        this._resyncRequested = true;
        this._socket.emit("sync-1", "");
    }

    public leave() {
        if (this._isLeft) return;
        this._isLeft = true;

        // Fire onLeave callbacks before cleanup
        for (const cb of this._callbacks.onLeave) {
            cb(this._view);
        }

        // Remove socket event listeners
        for (const [event, handler] of Object.entries(this._socketHandlers)) {
            this._socket.off(event, handler as any);
        }

        this._socket.disconnect();

        if (this._presencePing) {
            clearInterval(this._presencePing);
        }

        this._presence = [];
    }

    public update(document: F) {
        if (this._isLeft || !this._view) return;

        const ops = compare(this._view as object, document as object);
        if (ops.length === 0) return;

        // Safety valve: server not acknowledging — resync and drop this write.
        if (this._pending.length >= PENDING_MAX) {
            this._forcedResync();
            return;
        }

        const fromVersion = this._ackVersion + this._pending.length;
        const toVersion = fromVersion + 1;
        const id = randomUuid();

        this._pending.push({ id, fromVersion, toVersion, operations: ops, ts: Date.now() });
        this._view = structuredClone(document);

        this._socket.emit("document-patch", { id, operations: ops, fromVersion, toVersion });
    }


    public onChange(callback: (document: F) => void) {
        const index = this._callbacks.onChange.findIndex(cb => cb === callback);
        if (index >= 0) {
            this._callbacks.onChange[index] = callback;
            return;
        }

        this._callbacks.onChange.push(callback);
    }

    public offChange(callback: (document: F) => void) {
        this._callbacks.onChange = this._callbacks.onChange.filter(cb => cb !== callback);
    }

    public onLeave(callback: (document: F) => void) {
        const index = this._callbacks.onLeave.findIndex(cb => cb === callback);
        if (index >= 0) {
            this._callbacks.onLeave[index] = callback;
            return;
        }

        this._callbacks.onLeave.push(callback);
    }

    public offLeave(callback: (document: F) => void) {
        this._callbacks.onLeave = this._callbacks.onLeave.filter(cb => cb !== callback);
    }

    public onPresenceChange(callback: (document: ISyncDocumentPresent[]) => void) {
        const index = this._callbacks.onPresenceChange.findIndex(cb => cb === callback);
        if (index >= 0) {
            this._callbacks.onPresenceChange[index] = callback;
            return;
        }

        this._callbacks.onPresenceChange.push(callback);
    }

    public offPresenceChange(callback: (document: ISyncDocumentPresent[]) => void) {
        this._callbacks.onPresenceChange = this._callbacks.onPresenceChange.filter(cb => cb !== callback);
    }

}
