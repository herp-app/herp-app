import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { ISchema, Hid } from "herp-types";
import Permission from "../permissions/Permission.js";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance.js";
import User from "../user/User.js";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";
import FormCollaborationUser from "./FormCollaborationUser.js";
import type HerpId from "../utils/idProvider/IdProvider.js";



export default class FormCollaboration extends SharedDocumentInstance<IFormCollaborationData, FormCollaborationUser> {

    private _contentFieldSchema?: ISchema;
    private _permissionContentChange?: Permission;
    private _permissionContentRead?: Permission;
    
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
        const userDoc = await super.join(user);
        userDoc.loadContentPermissions({
            changePermission: this.permissionContentChange,
            readPermission: this.permissionContentRead,
        });
        userDoc.syncDocument();
        return userDoc;
    }


}