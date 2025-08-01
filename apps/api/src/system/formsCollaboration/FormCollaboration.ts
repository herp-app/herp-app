import Permission from "../permissions/Permission";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance";
import User from "../user/User";
import { IFormCollaborationData } from "./FormCollaborationData";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema";
import FormCollaborationUser from "./FormCollaborationUser";


export default class FormCollaboration extends SharedDocumentInstance<IFormCollaborationData, FormCollaborationUser> {

    private _permissionContentChange?: Permission;
    private _permissionContentRead?: Permission;
    
    get permissionContentChange() {
        return this._permissionContentChange;
    }

    get permissionContentRead() {
        return this._permissionContentRead;
    }


    constructor(name: string) {
        super(name, new FormCollaborationDataSchema(), FormCollaborationUser);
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