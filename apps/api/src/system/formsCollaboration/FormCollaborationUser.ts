import type { IValues } from "../fields/BaseCollection.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { FormFieldStates, IValues as IValuesBase } from "herp-types";
import type FormCollaboration from "./FormCollaboration.js";
import { presentUserValues } from "../user/userProjections.js";
import SharedDocumentUser from "../sharedDocument/SharedDocumentUser.js";
import Permission from "../permissions/Permission.js";
import { forEachValueDeep } from "../utils/helper.js";
import { schemaRunner } from "herp-core";
import jsonPatch from "fast-json-patch";
import PermissionService from "../permissions/PermissionService.js";
import PermissionChecker, { subjectOf } from "../permissions/PermissionChecker.js";
import _ from 'lodash';

/**
 * @file One user of a collaborative form: their value changes, checked against their permissions.
 */

export default class FormCollaborationUser extends SharedDocumentUser<IFormCollaborationData> {

    private _permissionCheckerContentChange: PermissionChecker;
    private _permissionCheckerContentRead: PermissionChecker;


    private get _collaboration(): FormCollaboration {
        return this._main as unknown as FormCollaboration;
    }

    public async setValues(values: IValues) {
        let newDocument = this.getDocument() as IFormCollaborationData;

        if (!newDocument.renderedFields) {
            newDocument.renderedFields = {};
        }

        const contentSchema = this._collaboration?.contentFieldSchema;

        if (contentSchema) {
            // Generate proper field states using schema (handles document, multiple, block types)
            const generatedFields: FormFieldStates = {};
            schemaRunner({
                schema: contentSchema,
                values: values as IValuesBase,
                path: [],
                renderedFieldsStates: generatedFields,
            });

            for (const [fieldPath, generatedState] of Object.entries(generatedFields)) {
                if (newDocument.renderedFields[fieldPath]) {
                    // Existing field: update value only, preserve metadata (edits, focus, touched, etc.)
                    newDocument.renderedFields[fieldPath].value = generatedState.value;
                } else {
                    // New field: use schema-generated state
                    newDocument.renderedFields[fieldPath] = generatedState;
                }

                // Add user to edits for non-excluded fields
                if (!generatedState.excluded) {
                    const userInEditors = newDocument.renderedFields[fieldPath].edits.find(u => u.userId === this.user._hid.toString());
                    if (!userInEditors) {
                        newDocument.renderedFields[fieldPath].edits.push({
                            userId: this.user._hid.toString()
                        });
                    }
                }
            }
        } else {
            // Fallback: flat field state generation when no schema is available
            forEachValueDeep(values, (value, path) => {
                const fieldPath = path.join(".");

                if (newDocument.renderedFields[fieldPath]) {
                    newDocument.renderedFields[fieldPath].value = value;
                } else {
                    newDocument.renderedFields[fieldPath] = {
                        changed: false,
                        edits: [],
                        error: "",
                        errorShow: false,
                        excluded: false,
                        focus: [],
                        path: path,
                        schemaPath: path,
                        touched: false,
                        initialValue: value,
                        value: value,
                    } as any;
                }

                const userInEditors = newDocument.renderedFields[fieldPath].edits.find(u => u.userId === this.user._hid.toString());
                if (!userInEditors) {
                    newDocument.renderedFields[fieldPath].edits.push({
                        userId: this.user._hid.toString()
                    });
                }
            });
        }

        const userInCollaborators = newDocument.collaborators.find(u => u.user._hid === this.user._hid.toString());
        if (!userInCollaborators) {
            // The collaborators list is shared with every participant: the directory view of the
            // user only, never their roles or password hash.
            newDocument.collaborators.push({
                user: presentUserValues(this.user),
                lastSeen: new Date(),
            });
        }

        var operations = jsonPatch.compare(this.getDocument(), newDocument);

        await this.patch({
            fromVersion: this.version,
            toVersion: this.version + 1,
            operations,
        });

    }


    public getValues(): IValues {
        let values: IValues = {};
        // A room without a document yet (a REST reader joined before any client sent a state)
        // has no values — an empty object, not a crash on `renderedFields`.
        const document = this.getDocument();
        if (document?.renderedFields) {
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
        // For this participant: an own grant (readOwn, updateOwn) reaches their own records.
        if (updatePermission) {
            this._permissionCheckerContentChange = PermissionService.getInstance().permission(updatePermission, this._roles, subjectOf(this.user));
        }

        if (readPermission) {
            this._permissionCheckerContentRead = PermissionService.getInstance().permission(readPermission, this._roles, subjectOf(this.user));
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

        // Record-state filter-disallow: if the current form values already match a
        // filter-based deny for the update action, reject the whole patch. The
        // field masking below only covers field-level permissions and skips
        // field-less filter permissions (getNotPermittedFieldPaths ignores them),
        // so this strict gate is what enforces e.g. "no edit once done==true" —
        // mirroring the REST update gate on the persisted record. The values carry
        // no owner, so they are judged with the owner fields of the record the room
        // edits; a create form's room makes a record that will be the participant's.
        const ownership = this._collaboration?.recordOwnership ?? { createdBy: this.user._hid.toString() };
        if (!this._permissionCheckerContentChange.hasAccessStrict({ ...value, ...ownership })) {
            patch.operations = [];
            return patch;
        }

        try {
            const fieldPaths = this._permissionCheckerContentChange.getNotPermittedFieldPaths(value).map(p => "/renderedFields/" + p.join("/"));
            if (!fieldPaths || fieldPaths.length <= 0) {
                return;
            }
    
            for (const [index, operation] of patch.operations.entries()) {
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

        for (const [index, operation] of patch.operations.entries()) {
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
                    console.log("E", e);
                }
            }
        }

        return patch;
    }


}