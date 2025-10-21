import type { IValues } from "../fields/BaseCollection.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import SharedDocumentUser from "../sharedDocument/SharedDocumentUser.js";
import Permission from "../permissions/Permission.js";
import { forEachValueDeep } from "../utils/helper.js";
import * as jsonPatch from "fast-json-patch";
import PermissionService from "../permissions/PermissionService.js";
import PermissionChecker from "../permissions/PermissionChecker.js";
import _ from 'lodash';

export default class FormCollaborationUser extends SharedDocumentUser<IFormCollaborationData> {

    private _permissionCheckerContentChange: PermissionChecker;
    private _permissionCheckerContentRead: PermissionChecker;


    public setValues(values: IValues) {
        let newDocument = this.getDocument() as IFormCollaborationData;

        forEachValueDeep(values, (value, path) => {

            if (newDocument.renderedFields && newDocument.renderedFields[path.join(".")]) {
                newDocument.renderedFields[path.join(".")].value = value;
                const userInEditors = newDocument.renderedFields[path.join(".")].edits.find(u => u.userId === this.user._hid.toString());
                if (!userInEditors) {
                    newDocument.renderedFields[path.join(".")].edits.push({
                        userId: this.user._hid.toString()
                    });
                }

            }

        });
        
        const userInCollaborators = newDocument.collaborators.find(u => u.user._hid === this.user._hid.toString());
        if (!userInCollaborators) {
            newDocument.collaborators.push({
                user: this.user.getValuesSave(),
                lastSeen: new Date(),
            });
        }

        var operations = jsonPatch.compare(this.getDocument(), newDocument);
        
        this.patch({
            fromVersion: this.version,
            toVersion: this.version + 1,
            operations,
        });

    }


    public getValues(): IValues {
        let values: IValues = {};
        const document = this.getDocument();
        if (document.renderedFields) {
            for (const [fieldPath, fieldFormData] of Object.entries(document.renderedFields)) {
                if (!fieldFormData.excluded) {
                    _.set(values, fieldPath, fieldFormData.value);
                }
            }
        }

        return values;
    }


    public async loadContentPermissions({changePermission: updatePermission, readPermission}: {changePermission?: Permission, readPermission?: Permission}) {
        if (!this._roles || this._roles.length === 0) {
            await this.loadPermissions();
        }
        if (updatePermission) {
            this._permissionCheckerContentChange = PermissionService.getInstance().permission(updatePermission, this._roles);
        }

        if (readPermission) {
            this._permissionCheckerContentRead = PermissionService.getInstance().permission(readPermission, this._roles);
        }
    }


    protected _alterSyncDocumentWithPermission(document: IFormCollaborationData): IFormCollaborationData {
        if (!this._permissionCheckerContentRead) {
            return document;
        }

        const values = this.getValues();
        try {
            const fieldPaths = this._permissionCheckerContentRead.getNotPermittedFieldPaths(values).map(p => (["renderedFields", ...p]));

            for (const path of fieldPaths) {
                _.unset(document, path);
            }
        } catch (e) {
            console.log("Error e", e);
        }


        return document;
    }


    protected _alterPatchWithChangePermission(patch) {
        if (!this._permissionCheckerContentChange) {
            return patch;
        }

        const value = this.getValues();
        try {
            const fieldPaths = this._permissionCheckerContentChange.getNotPermittedFieldPaths(value).map(p => "/renderedFields/" + p.join("/"));
            if (!fieldPaths || fieldPaths.length <= 0) {
                return;
            }
    
            for (const [index, operation] of patch.operations.entries()){
                for (const path of fieldPaths) {
                    if (operation.path && operation.path.startsWith(path)) {
                        patch.operations.splice(index);
                    }
                }
            }
            
        } catch (e) {
            this.syncDocument();
            console.log("Value error", e);    
        }
        return patch;
    }

    protected _alterPatchWithReadPermission(patch) {
        if (!this._permissionCheckerContentRead) {
            return patch;
        }

        const fieldPaths = this._permissionCheckerContentRead.getNotPermittedFieldPaths(this.getValues()).map(p => p.join("/"));

        if (!fieldPaths || fieldPaths.length <= 0) {
            return;
        }

        for (const [index, operation] of patch.operations.entries()){
            if (operation.path === "/renderedFields") {
                for (const path of fieldPaths) {
                    _.unset(patch.value, path);
                }

                continue;
            }

            for (const path of fieldPaths) {
                try {
                    if (operation.path && operation.path.startsWith("/renderedFields/" + path)) {
                        patch.operations.splice(index);
                    }
                } catch (e) {
                    console.log("E",e);
                }
            }
        }

        return patch;
    }


}