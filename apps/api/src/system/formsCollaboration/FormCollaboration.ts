import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { ISchema, Hid } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import Permission from "../permissions/Permission.js";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance.js";
import User from "../user/User.js";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";
import FormCollaborationUser from "./FormCollaborationUser.js";
import type HerpId from "../utils/idProvider/IdProvider.js";

/**
 * @file One live form collaboration room: a SharedDocumentInstance over the form's field states,
 * scoped to a bundle/entity, with the content permissions and the record ownership every
 * participant's changes are judged by. A user joins once, however many devices they connect.
 */


export default class FormCollaboration extends SharedDocumentInstance<IFormCollaborationData, FormCollaborationUser> {

    private _contentFieldSchema?: ISchema;
    private _permissionContentChange?: Permission;
    private _permissionContentRead?: Permission;
    private _recordOwnership?: Pick<IValues, "_hid" | "createdBy">;
    
    get contentFieldSchema() {
        return this._contentFieldSchema;
    }

    public setContentFieldSchema(schema: ISchema) {
        this._contentFieldSchema = schema;
    }

    get permissionContentChange() {
        return this._permissionContentChange;
    }

    get permissionContentRead() {
        return this._permissionContentRead;
    }

    /**
     * The owner fields of the record the room edits, as stored (`_hid`, `createdBy`). Form values
     * carry neither, so a participant's change is judged on the values together with these: an own
     * grant (updateOwn) reaches the record by them (see FormCollaborationUser). Undefined for a room
     * that names no record, a create form's.
     */
    get recordOwnership() {
        return this._recordOwnership;
    }

    public setRecordOwnership(ownership: Pick<IValues, "_hid" | "createdBy">) {
        this._recordOwnership = ownership;
    }

    private _bundle: Hid<"Bundle">;
    private _entity: Hid<"Entity">;

    get bundle(): Hid<"Bundle"> {
        return this._bundle;
    }

    get entity(): Hid<"Entity"> {
        return this._entity;
    }


    constructor(name: string, bundleId: HerpId, entityId: HerpId) {
        super(name, new FormCollaborationDataSchema(), FormCollaborationUser);

        this._bundle = bundleId.toString() as Hid<"Bundle">;
        this._entity = entityId.toString() as Hid<"Entity">;
        // REST callers join and leave per request (see routes/formsCollaboration.ts);
        // a room nobody joined again within this window is gone.
        this._idleTimeoutMs = 5 * 60 * 1000;
    }


    public async setPermissionContentChange(permission: Permission) {
        if (this._permissionContentChange) {
            return;
        }

        this._permissionContentChange = permission;

        for (const [, userDoc] of this.users) {
            await userDoc.loadContentPermissions({changePermission: this._permissionContentChange});
        }
    }

    public async setPermissionContentRead(permission: Permission) {
        if (this._permissionContentRead) {
            return;
        }

        this._permissionContentRead = permission;

        for (const [, userDoc] of this.users) {
            await userDoc.loadContentPermissions({readPermission: this._permissionContentRead});
        }
    }

    public async join(user: User) {
        // A further socket of a user already in the room (a second device) shares the user's
        // document as it is: re-syncing it would send sync-2 to the other device and drop the
        // edits it has not seen acknowledged yet.
        const alreadyJoined = this.users.has(user._hid.toString());
        const userDoc = await super.join(user);
        if (alreadyJoined) {
            return userDoc;
        }
        userDoc.loadContentPermissions({
            changePermission: this.permissionContentChange,
            readPermission: this.permissionContentRead,
        });
        userDoc.syncDocument();
        return userDoc;
    }


}