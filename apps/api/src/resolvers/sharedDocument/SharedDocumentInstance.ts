import Schema from "../../system/schemas/Schema";
import SchemaBase from "../../system/schemas/SchemaBase";
import SchemaService from "../../system/schemas/SchemaService";
import User, { IUser } from "../../system/user/User";
import * as jsonpatch from "fast-json-patch";
import { createHash } from "crypto";
import { IValues } from "../../system/fields/BaseCollection";
import SharedDocumentUser from "./SharedDocumentUser";
import { ValidationMode } from "../../system/schemas/ISchema";
import Permission from "../../system/permissions/Permission";

// Shared Types
export interface IPatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

export interface IPatchServer {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}

export interface ISyncDocumentServer {
    version: number;
    document: IValues;
}

export interface ISyncDocumentPresent {
    user: IUser;
    lastSeen: Date;
}

export default class SharedDocumentInstance {

    private _schema: SchemaBase;
    private _name: string;
    private _document: IValues = {_hid: ""};
    private _presence: ISyncDocumentPresent[] = [];
    private _version: number = 0;
    private _patchHistory: IPatchServer[] = [];
    private readonly _maxHistory = 100;
    private _clearPresenceInterval?: NodeJS.Timeout;
    private _users: Map<string, SharedDocumentUser> = new Map();
    private _permissionToChange?: Permission;
    private _permissionToRead?: Permission;


    get version() {
        return this._version;
    }

    get document() {
        return structuredClone(this._document);
    }

    get patchHistory() {
        return structuredClone(this._patchHistory);
    }

    get maxHistory() {
        return this._maxHistory;
    }

    get permissionToChange() {
        return this._permissionToChange;
    }

    get permissionToRead() {
        return this._permissionToRead;
    }

    public async setPermissionToChange(permission: Permission) {
       this._permissionToChange = permission;

       for (const [, userDoc] of this._users) {
            await userDoc.loadPermissions();
        }
    }

    public async setPermissionToRead(permission: Permission) {
        this._permissionToRead = permission;

        for (const [, userDoc] of this._users) {
            await userDoc.loadPermissions();
        }
    }


    constructor(name: string, schema: Schema | string) {
        this._name = name;
        this._schema = typeof schema === "string" ? SchemaService.getInstance().getSchemaGeneric(schema) : schema;
        this._clearPresenceInterval = setInterval(() => {
            this._cleanPresence();
        }, 4000);
    }


    public setInitialDocument(values: IValues) {
        if (Object.keys(this._document).length <= 1) { // 1 because of _hid
            this._document = values;
            this._version = 0;

            for (const [userId, doc] of this._users.entries()) {
                doc.syncDocument();
            }
        }
    }

    public async join(user: User): Promise<SharedDocumentUser> {
        if (this._users.has(user._hid.toString())) {
            return this._users.get(user._hid.toString());
        }

        const newUser = new SharedDocumentUser(this, user);
        this._users.set(user._hid.toString(), newUser);
        await newUser.loadPermissions();
        newUser.syncDocument();
        return newUser;
    }


    public leave(user: User) {
        if (this._users.has(user._hid.toString())) {
            this._users.delete(user._hid.toString());
            this._removeFromPresence(user);
        }
    }

    public delete() {
        for (const [, user] of this._users) {
            user.leave();
        }

        clearInterval(this._clearPresenceInterval);
    }




    public patch(patch: IPatchClient, user: User) {
        
        if (patch.fromVersion === this._version) {
            // check if patch already applied. If yes skip any further processing
            if (this._patchHistory.findIndex((p => p === patch)) >= 0) {
                return;
            }

            let documentToCheck =  this.document;
            jsonpatch.applyPatch(documentToCheck, patch.operations);

            // validate
            try {
                const doc = this._schema.build(documentToCheck, undefined, {validationMode: ValidationMode.update, strict: true});
            
                const diff = jsonpatch.compare(this._document, doc.getValuesSave());
                
                this._document = doc.getValuesSave();

                this._patchHistory.push({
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

            } catch (e) {
                // validation errors just leave by
            }
        } else {
            this._users.get(user._hid.toString())?.syncDocument();
        }
    }


    private _getStateHash(): string {
        return createHash("sha256").update(JSON.stringify(this._document)).digest("hex").toString();
    }


    public setPresence(user: User, sendUpdate: boolean = false) {
        const alreadyPresentIndex = this._presence.findIndex((p) => p.user._hid.toString() === user._hid.toString());
        
        if (alreadyPresentIndex < 0) {
            this._presence.push({
               user: user.getValuesSave(),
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

        if (newPresence !== this._presence) {
            for (const [, users] of this._users) {
                users.setPresentUsers(this._presence);
            }
            this._presence = newPresence;
        }
    }



}