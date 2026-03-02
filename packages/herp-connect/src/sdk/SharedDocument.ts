import { Socket } from "socket.io-client";
import HerpConnect from "../HerpConnect.js";
import crypto from "crypto";
import { IPatchServer, ISyncDocumentPresent } from "herp-types";
import _ from "lodash";
import { compare, applyPatch } from "fast-json-patch/index.mjs";
import { stableStringify } from "herp-types/utils";


type SharedDocumentOptions = {
    presence: boolean;
    presencePing: boolean;
    leaveWhenAlone: boolean;
}

export default class SharedDocument<F = unknown> {

    protected _socket: Socket;

    protected _document: F;
    private _preOptimisticDocument: F | null = null;
    protected _presence: ISyncDocumentPresent[] = [];
    private _version: number = 0;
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
        return structuredClone(this._document);
    }

    get version(): number {
        return this._version;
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

        this._socketHandlers["document-init"] = ({version, document}: {version: number, document: F}) => {
            if (this._isLeft) return;
            this._document = document;
            this._version = version;

            for (const cb of this._callbacks.onChange) {
                cb(this._document);
            }
        };

        this._socketHandlers["sync-2"] = ({version, document}: {version: number, document: F}) => {
            if (this._isLeft) return;
            this._document = document;
            this._version = version;

            for (const cb of this._callbacks.onChange) {
                cb(this._document);
            }
        };

        this._socketHandlers["document-patch"] = (patch: IPatchServer) => {
            if (this._isLeft) return;

            if (patch.fromVersion === this._version) {
                try {
                    const updatedDocument = applyPatch(
                        structuredClone(this._document),
                        patch.operations,
                    ).newDocument;

                    // check integrity:
                    if (this._hashState(updatedDocument) === patch.integrityCheck) {
                        this._document = updatedDocument;
                        this._version = patch.toVersion;

                        for (const cb of this._callbacks.onChange) {
                            cb(this._document);
                        }
                        return;
                    }
                } catch (e) {
                    // Patch application failed, fall through to sync
                }
            }

            // Patch already applied (optimistic update echo):
            if (patch.toVersion === this._version) {
                if (this._hashState(this._document) === patch.integrityCheck) {
                    this._preOptimisticDocument = null;
                    return;
                }

                // Hash mismatch — server schema validation modified the document.
                // Apply server's authoritative operations to the pre-optimistic document.
                if (this._preOptimisticDocument) {
                    try {
                        const serverDocument = applyPatch(
                            structuredClone(this._preOptimisticDocument),
                            patch.operations,
                        ).newDocument;

                        if (this._hashState(serverDocument) === patch.integrityCheck) {
                            this._document = serverDocument;
                            this._preOptimisticDocument = null;

                            for (const cb of this._callbacks.onChange) {
                                cb(this._document);
                            }
                            return;
                        }
                    } catch (e) {
                        // Fall through to sync
                    }
                }

                this._preOptimisticDocument = null;
            }

            // request sync
            this._socket.emit("sync-1", this._hashState(this._document));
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

    public leave() {
        if (this._isLeft) return;
        this._isLeft = true;

        // Fire onLeave callbacks before cleanup
        for (const cb of this._callbacks.onLeave) {
            cb(this._document);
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
        if (this._isLeft || !this._document) return;

        this._preOptimisticDocument = structuredClone(this._document);

        const patches = compare(this._document, document);

        if (patches.length > 0) {
            this._document = structuredClone(document);
            this._version++

            this._socket.emit("document-patch", {
                operations: patches,
                fromVersion: this._version - 1,
                toVersion: this._version,
            });
        }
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
