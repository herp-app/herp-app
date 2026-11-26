import type BaseCollection from "../../system/fields/BaseCollection.js";
import type { IValues } from "../../system/fields/BaseCollection.js";
import type { IPatchClient, IPatchServer, ISyncDocumentPresent, ISyncDocumentServer as ISyncDocumentServerBase, PatchResult } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import Schema from "../../system/schemas/Schema.js";
import SchemaService from "../../system/schemas/SchemaService.js";
import SchemaBase from "../../system/schemas/SchemaBase.js";
import User from "../../system/user/User.js";
import jsonPatch from "fast-json-patch";
import { createHash } from "crypto";
import { stableStringify } from "herp-types/utils";
import SharedDocumentUser from "./SharedDocumentUser.js";
import { ValidationMode } from "../../system/schemas/ISchema.js";
import Permission from "../../system/permissions/Permission.js";
import ValidationError from "../../system/schemas/ValidationError.js";
import SystemLogMessageService from "../../system/systemLogMessages/SystemLogMessageService.js";
import { presentUserValues } from "../user/userProjections.js";

/**
 * @file One shared document room: it holds the document, applies client and server patches
 * through the schema and sends the patches to every joined user.
 * The document is kept in its JSON form (a Date is an ISO string), the same form the clients get
 * over the wire. So a diff never compares a Date with a Date, and the state hash matches the client.
 */

/**
 * The JSON form of a built document: a Date becomes its ISO string, like on the wire.
 * fast-json-patch would diff two Date objects into one op per character of the date.
 * The JSON round trip is already a deep copy, so it reads the values without cloneValues().
 * Empty values become undefined, the same as cloneValues() does it.
 */
const toJsonDocument = (doc: BaseCollection): IValues => {
    const json = JSON.parse(JSON.stringify(doc.values ?? {})) as IValues;
    return (Object.keys(json).length > 0 ? json : undefined) as IValues;
};


export type { ISyncDocumentPresent };

export interface ISyncDocumentServer extends OverrideKeys<ISyncDocumentServerBase, {
    document: IValues,
}> {}


type DeleteListenerCallback = (room: SharedDocumentInstance) => void;

export default class SharedDocumentInstance<D extends IValues = IValues, U extends SharedDocumentUser = SharedDocumentUser<D>> {

    private _schema: SchemaBase;
    private _name: string;
    private _document: IValues = {_hid: ""};
    private _presence: ISyncDocumentPresent[] = [];
    private _version: number = 0;
    private _patchHistory: IPatchServer[] = [];
    /** Serialises every `_document`/`_version` mutation, see `_enqueue`. */
    private _patchQueue: Promise<unknown> = Promise.resolve();
    /** Tasks enqueued and not yet settled — 0 means nothing can be suspended mid-mutation. */
    private _queueDepth: number = 0;
    private readonly _maxHistory = 100;
    private _clearPresenceInterval?: NodeJS.Timeout;
    private _users: Map<string, U> = new Map();
    /**
     * Idle sweep, opt-in per subclass: a room that has had no user for this
     * long deletes itself. Socket rooms die with their namespace; a room that
     * was only ever touched over REST has nobody to delete it and would keep
     * its document, patch history and presence timer forever.
     */
    protected _idleTimeoutMs?: number;
    private _emptySince: number = Date.now();
    private _permissionToChange?: Permission;
    private _permissionToRead?: Permission;
    private _onDeleteListener: DeleteListenerCallback[] = [];

   
    get name() {
        return this._name;
    }
    
    get version() {
        return this._version;
    }

    get document(): D {
        return structuredClone(this._document) as D;
    }

    get patchHistory() {
        return structuredClone(this._patchHistory);
    }

    get maxHistory() {
        return this._maxHistory;
    }

    get presence() {
        return this._presence;
    }

    get permissionToChange() {
        return this._permissionToChange;
    }

    get permissionToRead() {
        return this._permissionToRead;
    }

    get users() {
        return this._users;
    }

    public async setPermissionToChange(permission: Permission) {
        if (this._permissionToChange) {
            return;
        }

        this._permissionToChange = permission;

        for (const [, userDoc] of this._users) {
            await userDoc.loadPermissions();
        }
    }

    public async setPermissionToRead(permission: Permission) {
        if (this._permissionToRead) {
            return;
        }

        this._permissionToRead = permission;

        for (const [, userDoc] of this._users) {
            await userDoc.loadPermissions();
        }
    }


    constructor(name: string, schema: Schema | string, private UserDocumentClass: new (main: SharedDocumentInstance, user: User) => U = SharedDocumentUser as new (main: SharedDocumentInstance, user: User) => U) {
        this._name = name;
        this._schema = typeof schema === "string" ? SchemaService.getInstance().getSchemaGeneric(schema) : schema;
        this._clearPresenceInterval = setInterval(() => {
            this._cleanPresence();
            this._sweepIfIdle();
        }, 4000);
    }

    private _sweepIfIdle() {
        if (this._idleTimeoutMs === undefined || this._users.size > 0) {
            return;
        }
        if (Date.now() - this._emptySince >= this._idleTimeoutMs) {
            this.delete();
        }
    }


    /**
     * Runs a `_document`/`_version` mutation strictly after everything already
     * queued. `_patch` suspends at its schema build, so a mutator running
     * outside the queue could slip into that window and be overwritten when
     * the build resumes on the pre-mutation state.
     */
    private _enqueue<T>(task: () => T | Promise<T>): Promise<T> {
        this._queueDepth++;
        const run = this._patchQueue.then(task);
        // The chain must survive a failing task, or every later one would be
        // dropped with it.
        this._patchQueue = run.then(
            () => { this._queueDepth--; },
            () => { this._queueDepth--; },
        );
        return run;
    }


    /**
     * Sets the starting document — once, later calls no-op.
     *
     * Synchronous while nothing is queued (callers read `document` right after
     * the call, and `ContextDocument` overrides this signature); with a patch
     * in flight the write must instead wait its turn in the queue, where a
     * failure can only be logged — no caller is left to receive it.
     */
    public setInitialDocument(values: IValues) {
        if (this._queueDepth === 0) {
            this._applyInitialDocument(values);
            return;
        }

        this._enqueue(() => this._applyInitialDocument(values)).catch((error: unknown) => {
            SystemLogMessageService.getInstance().logFromUnknownError(error);
        });
    }

    private _applyInitialDocument(values: IValues) {
        if (Object.keys(this._document).length <= 1) { // 1 because of _hid
            this._document = toJsonDocument(this._schema.build(values));
            this._version = 0;

            for (const [, doc] of this._users.entries()) {
                doc.syncDocument();
            }
        }
    }

    public async join(user: User): Promise<U> {
        if (this._users.has(user._hid.toString())) {
            return this._users.get(user._hid.toString());
        }

        const newUser = this._newUserDoc(user);
        this._users.set(user._hid.toString(), newUser);
        await newUser.loadPermissions();
        newUser.syncDocument();
        return newUser;
    }

    private _newUserDoc(user: User): U {
        return new this.UserDocumentClass(this, user);
    }


    public leave(user: User) {
        if (this._users.has(user._hid.toString())) {
            this._users.delete(user._hid.toString());
            this._removeFromPresence(user);
            if (this._users.size === 0) {
                this._emptySince = Date.now();
            }
        }
    }

    public delete() {
        for (const [, user] of this._users) {
            user.leave();
        }

        for (const callback of this._onDeleteListener) {
            callback(this);
        }

        clearInterval(this._clearPresenceInterval);
    }




    /**
     * Applies a client patch — strictly one at a time.
     *
     * Without the queue two patches arriving in quick succession would both
     * read the document at their own start, both pass the version gate, and the
     * later one would write back a state missing the earlier one's change.
     */
    public patch(patch: IPatchClient, user: User): Promise<PatchResult> {
        return this._enqueue(() => this._patch(patch, user));
    }


    private async _patch(patch: IPatchClient, user: User): Promise<PatchResult> {

        if (patch.fromVersion === this._version) {
            // check if patch already applied by matching version range
            if (this._patchHistory.some(p => p.fromVersion === patch.fromVersion && p.toVersion === patch.toVersion)) {
                // A rejected patch produces no echo — resync the sender so its
                // pending queue does not stall on a head that will never ack.
                this._users.get(user._hid.toString())?.syncDocument();
                return "rejected";
            }

            // Filter out operations targeting _hid (immutable identifier)
            patch.operations = patch.operations.filter(op => op.path !== "/_hid");

            if (patch.operations.length === 0) {
                this._users.get(user._hid.toString())?.syncDocument();
                return "rejected";
            }

            try {
                let documentToCheck = this.document;
                jsonPatch.applyPatch(documentToCheck, patch.operations);

                // A field resolving its schema at runtime needs its preparation
                // pass — update mode counts as authoring for it, so plain build()
                // would leave it without a schema and reject the patch.
                // `buildPrepared` sits on Schema, not on the SchemaBase this
                // class is typed against.
                const preparable = this._schema as unknown as Partial<Schema>;
                const doc = typeof preparable.buildPrepared === "function"
                    ? await preparable.buildPrepared(documentToCheck, undefined, {validationMode: ValidationMode.update, strict: true})
                    : this._schema.build(documentToCheck, undefined, {validationMode: ValidationMode.update, strict: true});

                const built = toJsonDocument(doc);
                const diff = jsonPatch.compare(this._document, built);

                this._document = built;

                this._patchHistory.push({
                    // Mirror the originating client patch's id so the sender can
                    // match this echo exactly. Absent for id-less (old) clients.
                    id: patch.id,
                    operations: diff,
                    fromVersion: this._version,
                    toVersion: this._version + 1,
                    integrityCheck: this._getStateHash(),
                });
                this._version++;

                if (this._patchHistory.length > this._maxHistory) {
                    this._patchHistory.shift();
                }

                for (const [, userDoc] of this._users.entries()) {
                    userDoc.applyLatestPatches();
                }

                return "applied";

            } catch (e) {
                // patch application or validation errors reject the patch —
                // resync the sender so its pending head does not stall.
                // Only those two classes are expected client garbage; anything
                // else is a schema/platform bug and must not vanish into the
                // same silent reject.
                if (!(e instanceof ValidationError) && !(e instanceof jsonPatch.JsonPatchError)) {
                    SystemLogMessageService.getInstance().logFromUnknownError(e);
                }
                this._users.get(user._hid.toString())?.syncDocument();
                return "rejected";
            }
        } else {
            this._users.get(user._hid.toString())?.syncDocument();
            return "synced";
        }
    }


    /**
     * Server-authoritative document update (no client patch, no acting user):
     * live projections (e.g. workflow job traces) replace the whole document
     * here. Runs through the same schema-build + patch-history pipeline as
     * patch() — and never inside one: with a patch suspended at its schema
     * build the update waits its turn in the queue. While the queue is idle it
     * runs synchronously, so publishers can observe version/document right
     * after the call. Every joined user receives a regular document-patch (or
     * a full sync when their history ran over). Resolves false when nothing
     * changed or the values do not build against the schema; never rejects,
     * so publishers may fire and forget.
     */
    public applyServerUpdate(values: IValues): Promise<boolean> {
        if (this._queueDepth === 0) {
            return Promise.resolve(this._applyServerUpdate(values));
        }

        return this._enqueue(() => this._applyServerUpdate(values));
    }

    private _applyServerUpdate(values: IValues): boolean {
        try {
            // No defensive input clone: build() reads the values and the
            // built document is only consumed through toJsonDocument() below.
            // Nothing retains references into the caller's object.
            const doc = this._schema.build(values, undefined, {validationMode: ValidationMode.update, strict: true});
            // One copy for compare AND assign, the copy is the expensive part
            // of every publish. The JSON form keeps the diff free of Date objects.
            const built = toJsonDocument(doc);
            const diff = jsonPatch.compare(this._document, built);
            if (diff.length === 0) {
                return false;
            }

            this._document = built;
            this._patchHistory.push({
                id: null,
                operations: diff,
                fromVersion: this._version,
                toVersion: this._version + 1,
                integrityCheck: this._getStateHash(),
            });
            this._version++;

            if (this._patchHistory.length > this._maxHistory) {
                this._patchHistory.shift();
            }

            for (const [, userDoc] of this._users.entries()) {
                userDoc.applyLatestPatches();
            }

            return true;
        } catch (e) {
            // A server update that does not build against the schema is a
            // BUG in the publishing code path (clients never reach this) —
            // it must never be swallowed into a silent "nothing changed".
            SystemLogMessageService.getInstance().log({
                message: `SharedDocumentInstance "${this._name}": applyServerUpdate failed`,
                variant: "error",
                source: "server",
                readableOnUi: false,
                details: e instanceof Error ? e.stack : String(e),
            });
            return false;
        }
    }

    private _getStateHash(): string {
        return createHash("sha256").update(stableStringify(this._document)).digest("hex").toString();
    }


    public setPresence(user: User, sendUpdate: boolean = false) {
        const alreadyPresentIndex = this._presence.findIndex((p) => p.user._hid.toString() === user._hid.toString());
        
        if (alreadyPresentIndex < 0) {
            this._presence.push({
                // Presence goes to every participant: the directory view only, no roles, no password hash.
                user: presentUserValues(user),
                lastSeen: new Date(),
            });

            for (const [, users] of this._users) {
                users.setPresentUsers(this._presence);
            }
        } else {
            this._presence[alreadyPresentIndex].lastSeen = new Date();
            if (sendUpdate) {
                for (const [, users] of this._users) {
                    users.setPresentUsers(this._presence);
                }
            }
        }
        
    }

    private _removeFromPresence(user: User) {
        const newPresence = this._presence.filter((p) => p.user._hid.toString() !== user._hid.toString());
        this._presence = newPresence;
        for (const [userId, users] of this._users) {
            if (userId === user._hid.toString()) {
                continue;
            }

            users.setPresentUsers(newPresence);
        }
    }


    private _cleanPresence() {
        const newPresence = this._presence.filter(p => (Date.now() - p.lastSeen.getTime() <= 10 * 1000));

        if (newPresence.length !== this._presence.length) {
            this._presence = newPresence;
            for (const [, users] of this._users) {
                users.setPresentUsers(this._presence);
            }
        }
    }

    public onDelete(callback: DeleteListenerCallback) {
        this._onDeleteListener.push(callback);
    }

    public offDelete(callback: DeleteListenerCallback) {
        this._onDeleteListener = this._onDeleteListener.filter(c => c !== callback);
    }


}