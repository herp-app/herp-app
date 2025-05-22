import { IValues } from "../../system/fields/BaseCollection";
import User from "../../system/user/User";
import SharedDocumentInstance, { IPatchClient, IPatchServer, ISyncDocumentPresent, ISyncDocumentServer } from "./SharedDocumentInstance";
import * as jsonPatch from "fast-json-patch";
import { createHash } from "crypto";

type ChangeListenerCallback = (patch: IPatchServer) => void;
type SyncListenerCallback = (patch: ISyncDocumentServer) => void;
type PresenceChangeListenerCallback = (present: ISyncDocumentPresent[]) => void;

export default class SharedDocumentUser {

    private _main: SharedDocumentInstance;
    private _user: User;
    private _document: IValues = {_hid: ""};
    private _version: number = 0;
    private _patchHistory: IPatchServer[] = [];

    private _onChangeListener: ChangeListenerCallback[] = [];
    private _onSyncListener: SyncListenerCallback[] = [];
    private _onPresentChangeListener: PresenceChangeListenerCallback[] = [];

    get version() {
        return this._version;
    }

    get patchHistory() {
        return this._patchHistory;
    }

    constructor(main: SharedDocumentInstance, user: User) {
        this._main = main;
        this._user = user;
    }

    
    public leave() {
        if (this._main) {
            this._main.leave(this._user);
            this._main = undefined;
        }

        this._onChangeListener = [];
        this._onSyncListener = [];
        this._document = undefined;
    }

    public syncDocument() {
        if (!this._main) {
            return;
        }

        this._document = this._main.document;
        this._version = this._main.version;
        this._patchHistory = this._main.patchHistory;
    }


    public getDocument(): IValues {
        return this._document;
    }

    public patch(patch: IPatchClient, stopPropagation: boolean = false) {
        // Check sync with main
        if (this._version !== this._main.version) {
            this.syncDocument();
        }

        this._main.patch(patch, this._user);
    }

    public applyLatestPatches() {

        const patchesToApply = this._main.patchHistory.filter(p => p.fromVersion >= this._version);

        for (const patch of patchesToApply) {
            // client is in sync and patch can be applied
            jsonPatch.applyPatch(this._document, patch.operations);
            this._patchHistory.push({
                operations: patch.operations,
                fromVersion: this._version,
                toVersion: this._version + 1,
                integrityCheck: this.getStateHash(),
            });
            this._version++;
    
            if (this._patchHistory.length > this._main.maxHistory) {
                this._patchHistory.shift();
            }

            for (const callback of this._onChangeListener) {
                callback(patch);
            }
        }

    }

    public pingPresent() {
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
        return createHash("sha256").update(JSON.stringify(this._document)).digest("hex").toString();
    }


}