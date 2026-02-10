import { Socket } from "socket.io-client";
import HerpConnect from "../HerpConnect.js";
import crypto from "crypto";
import { IPatchServer, ISyncDocumentPresent } from "herp-types";
import _ from "lodash";
import { compare, applyPatch } from "fast-json-patch/index.mjs";
import { stableStringify } from "herp-types/utils";


type SharedDocumentOptions = {
    presence: boolean;
    leaveWhenAlone: boolean;
}

export default class SharedDocument<F = unknown> {

    protected _socket: Socket;

    protected _document: F;
    protected _presence: ISyncDocumentPresent[];
    private _version: number;
    private _presencePing: NodeJS.Timeout;
    protected _options: SharedDocumentOptions = {
        presence: true,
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


    constructor(private _namespace: string, private _connector: HerpConnect, options?: Partial<SharedDocumentOptions>) {
        this._socket = this._connector.websocket.connect(this._namespace);
        this._options = {
            ...this._options,
            ...options,
        }

        this._socket.on("document-init", ({version, document}: {version: number, document: F}) => {
            this._document = document;
            this._version = version;

            for (const cb of this._callbacks.onChange) {
                cb(this._document);
            }
        });
        
        this._socket.on("sync-2", ({version, document}: {version: number, document: F}) => {
            this._document = document;
            this._version = version;

            for (const cb of this._callbacks.onChange) {
                cb(this._document);
            }
        });

        this._socket.on("document-patch", (patch: IPatchServer) => {
            
            if (patch.fromVersion === this._version) {        
                const updatedDocument = applyPatch(
                    structuredClone(this._document),
                    patch.operations,
                ).newDocument;
                
                // check integrity:
                if (this._hashState(updatedDocument) === patch.integrityCheck) {
                    this._document = updatedDocument;
                    this._version = patch.toVersion;
                    // Notify document change
                    
                    for (const cb of this._callbacks.onChange) {
                        cb(this._document);
                    }
                    return;
                }

            }

            // Patch already applied:
            if (patch.toVersion === this._version && this._hashState(this._document) === patch.integrityCheck) {
                return;
            }

            // request sync
            this._socket.emit("sync-1", this._hashState(this._document));
        });

        this._socket.on("presence-update", (present: ISyncDocumentPresent[]) => {
            this._presence = present;
            for (const cb of this._callbacks.onPresenceChange) {
                cb(this._presence);
            }

            // leaveWhenAlone functionality
            if (this._options.leaveWhenAlone) {
                if (SharedDocument._waitAloneUpdateCalls >= this._aloneUpdateCalls) {
                    if (present.length <= 1) {
                        this._aloneUpdateCalls++;
                    }
                }
                if (SharedDocument._waitAloneUpdateCalls < this._aloneUpdateCalls) {
                    this.leave();
                }
            }
            
        });

        if (this._options.presence) {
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
        this._socket.disconnect();

        if (this._presencePing) {
            clearInterval(this._presencePing);
        }
    }
    
    public update(document: F) {
        const patches = compare(this._document, document);
        
        if (patches.length > 0) {
            this._document = document;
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

    public onLeave(callback: (document: F) => void) {
        const index = this._callbacks.onLeave.findIndex(cb => cb === callback);
        if (index >= 0) {
            this._callbacks.onLeave[index] = callback;
            return;
        }

        this._callbacks.onLeave.push(callback);
    }

    public onPresenceChange(callback: (document: ISyncDocumentPresent[]) => void) {
        const index = this._callbacks.onPresenceChange.findIndex(cb => cb === callback);
        if (index >= 0) {
            this._callbacks.onPresenceChange[index] = callback;
            return;
        }

        this._callbacks.onPresenceChange.push(callback);
    }

}