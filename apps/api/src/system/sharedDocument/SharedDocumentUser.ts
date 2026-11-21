import type { IValues } from "../../system/fields/BaseCollection.js";
import type {ISyncDocumentPresent, ISyncDocumentServer } from "./SharedDocumentInstance.js";
import type { IPatchClient, IPatchServer, PatchResult} from "herp-types";
import User from "../../system/user/User.js";
import SharedDocumentInstance from "./SharedDocumentInstance.js";
import { createHash } from "crypto";
import { stableStringify } from "herp-types/utils";
import PermissionService from "../../system/permissions/PermissionService.js";
import PermissionChecker from "../../system/permissions/PermissionChecker.js";
import Role from "../../system/user/Role.js";
import jsonPatch from "fast-json-patch";

type ChangeListenerCallback = (patch: IPatchServer) => void;
type SyncListenerCallback = (patch: ISyncDocumentServer) => void;
type PresenceChangeListenerCallback = (present: ISyncDocumentPresent[]) => void;

export default class SharedDocumentUser<D extends IValues = IValues> {

    protected _main: SharedDocumentInstance;
    private _user: User;
    protected _roles: Array<Role>;
    private _document: IValues = {_hid: ""};
    private _version: number = 0;
    private _patchHistory: IPatchServer[] = [];

    private _onChangeListener: ChangeListenerCallback[] = [];
    private _onSyncListener: SyncListenerCallback[] = [];
    private _onPresentChangeListener: PresenceChangeListenerCallback[] = [];

    private _permissionCheckerToChange: PermissionChecker;
    private _permissionCheckerToRead: PermissionChecker;

    get version() {
        return this._version;
    }

    get patchHistory() {
        return this._patchHistory;
    }

    get user() {
        return this._user;
    }

    constructor(main: SharedDocumentInstance, user: User) {
        this._main = main;
        this._user = user;
    }

    
    /**
     * Leaving the document cleans up everything
     */
    public leave() {
        if (this._main) {
            this._main.leave(this._user);
            this._main = undefined;
        }

        this._onChangeListener = [];
        this._onSyncListener = [];
        this._document = undefined;
    }


    /**
     * in case path History is out of version then a complete document sync can be done.
     * @returns 
     */
    public syncDocument() {
        if (!this._main) {
            return;
        }

        this._document = this._main.document;
        if (this._permissionCheckerToChange) {
            this._document = this._permissionCheckerToRead.applyPermissionOnContent(this._main.document);
        }
        this._document = this._alterSyncDocumentWithPermission(this._document as D);

        this._version = this._main.version;

        this._patchHistory = this._main.patchHistory.map(patch => {
            const newPatch = {
                ...patch,
                operations: this._patchOperationsWithReadPermission(patch),
                integrityCheck: "",
            };

            return newPatch;
        });

        if (this._patchHistory.length > 0) {
            this._patchHistory[this._patchHistory.length - 1].integrityCheck = this.getStateHash();
        }

        for (const callback of this._onSyncListener) {
            callback({
                document: this._document,
                version: this._version,
            });
        }
    }


    public getDocument(): D {
        return structuredClone(this._document) as D;
    }

    /** Whether a document is held — the cheap check for the handlers that
     *  otherwise cloned the whole document just to test for it. */
    public hasDocument(): boolean {
        return this._document !== undefined && this._document !== null;
    }


    /**
     * Actively path the document by giving it down to the main. Main will then patch the children including the patching child
     * When permission is set it will also prove patch to be allowed
     * @param patch 
     * @returns 
     */
    public async patch(patch: IPatchClient): Promise<PatchResult> {
        if (!this._main) { return "rejected"; }
        // Check sync with main
        if (this._version !== this._main.version) {
            this.syncDocument();
        }


        if (this._permissionCheckerToChange) {
            // Strict: evaluate filter-based disallows against the CURRENT document
            // state. The loose `hasAccess()` ignores filters, which let a
            // field-less filter-disallow (e.g. "no edit once done==true") be
            // bypassed on this live-edit channel — the REST update path gates on
            // the persisted record for the same reason.
            if (!this._permissionCheckerToChange.hasAccessStrict(this._main.document as IValues)) {
                return "rejected";
            }

            let documentToCheck =  this._main.document;
            try {
                jsonPatch.applyPatch(documentToCheck, patch.operations);
                const fieldPaths = this._permissionCheckerToChange.getNotPermittedFieldPaths(documentToCheck).map(p => "/" + p.join("/"));

                patch.operations = patch.operations.filter(operation => !fieldPaths.includes(operation.path));

            } catch (e) {
                this.syncDocument();
                return "synced";
            }
        }

        this._alterPatchWithChangePermission(patch);


        if (patch?.operations && patch.operations.length > 0) {
            return this._main.patch(patch, this._user);
        }

        return "rejected";
    }


    /**
     * Applies the latest patches from the main document by also checking permissions if given.
     */
    public applyLatestPatches() {
        if (!this._main) { return; }

        // If user is behind main version but no matching patches exist in history,
        // the history has overflowed and we need a full sync
        if (this._version < this._main.version) {
            const patchHistory = this._main.patchHistory;
            const oldestInHistory = patchHistory.length > 0 ? patchHistory[0].fromVersion : this._main.version;

            if (this._version < oldestInHistory) {
                this.syncDocument();
                return;
            }
        }

        const patchesToApply = this._main.patchHistory.filter(p => p.fromVersion >= this._version);

        for (const patch of patchesToApply) {
            const filteredOperations = this._patchOperationsWithReadPermission(patch);
            const newPatch: IPatchServer = {
                id: patch.id,
                operations: filteredOperations,
                fromVersion: this._version,
                toVersion: this._version + 1,
                integrityCheck: "",
            };

            if (filteredOperations && filteredOperations.length > 0) {
                try {
                    jsonPatch.applyPatch(this._document, filteredOperations);
                } catch (e) {
                    // Patch application failed - document may be inconsistent, trigger full sync
                    this.syncDocument();
                    return;
                }
            }

            newPatch.integrityCheck = this.getStateHash();


            this._patchHistory.push(newPatch);
            this._version++;


            if (this._patchHistory.length > this._main.maxHistory) {
                this._patchHistory.shift();
            }

            for (const callback of this._onChangeListener) {
                callback(newPatch);
            }
        }

    }


    /**
     * removes operations when path has no permission
     * @param patch 
     * @returns 
     */
    private _patchOperationsWithReadPermission(patch: IPatchServer): IPatchServer["operations"] {
        let filteredOperations = [...patch.operations];

        if (this._permissionCheckerToRead) {
            let documentToCheck =  this._main.document;

            try {
                jsonPatch.applyPatch(documentToCheck, patch.operations);

                const fieldPaths = this._permissionCheckerToRead.getNotPermittedFieldPaths(documentToCheck).map(p => "/" + p.join("/"));

                filteredOperations = filteredOperations.filter(operation => !fieldPaths.includes(operation.path));
            } catch (e) {

                console.log("Error in ", e, patch, documentToCheck);
            }
        }

        const filteredPatch = { ...patch, operations: filteredOperations };
        this._alterPatchWithReadPermission(filteredPatch);

        return filteredPatch.operations;
    }

    /**
     * Enables custom permission logic 
     * @param patch 
     * @returns 
     */
    protected _alterPatchWithReadPermission(patch: IPatchServer): IPatchServer {
        return patch;
    }

    /**
     * Enables custom permission logic 
     * @param patch 
     * @returns 
     */
    protected _alterPatchWithChangePermission(patch: IPatchClient): IPatchClient {
        return patch;
    }

    /**
     * Enables custom permission logic for document syncing
     * @param patch 
     * @returns 
     */
    protected _alterSyncDocumentWithPermission(document: D): D {
        return document;
    }



    /**
     * Tell the document you are still here
     */
    public pingPresent() {
        if (!this._main) { return; }
        this._main.setPresence(this._user);
    }


    public setPresentUsers(users: ISyncDocumentPresent[]) {
        for (const callback of this._onPresentChangeListener) {
            callback(users);
        }
    }


    public onChange(callback: ChangeListenerCallback) {
        this._onChangeListener.push(callback);
    }

    public onSync(callback: SyncListenerCallback) {
        this._onSyncListener.push(callback);
    }
 
    public onPresentChange(callback: PresenceChangeListenerCallback) {
        this._onPresentChangeListener.push(callback);
    }

    public offChange(callback: ChangeListenerCallback) {
        this._onChangeListener = this._onChangeListener.filter(c => c !== callback);
    }

    public offSync(callback: SyncListenerCallback) {
        this._onSyncListener = this._onSyncListener.filter(c => c !== callback);
    }

    public offPresentChange(callback: PresenceChangeListenerCallback) {
        this._onPresentChangeListener = this._onPresentChangeListener.filter(c => c !== callback);
    }

    public getStateHash(): string {
        return createHash("sha256").update(stableStringify(this._document)).digest("hex").toString();
    }

    public async loadPermissions() {
        if (!this._roles || this._roles.length === 0) {
            this._roles = await this._user.getRoles();
        }
        if (this._main.permissionToChange) {
            this._permissionCheckerToChange = PermissionService.getInstance().permission(this._main.permissionToChange, this._roles);
        }

        if (this._main.permissionToRead) {
            this._permissionCheckerToRead = PermissionService.getInstance().permission(this._main.permissionToRead, this._roles);
        }
    }


}