import { IValues } from "../fields/BaseCollection";
import SharedDocumentUser from "../sharedDocument/SharedDocumentUser";
import { forEachValueDeep } from "../utils/helper";
import * as jsonPatch from "fast-json-patch";
import { IFormCollaborationData } from "./FormCollaborationData";

export default class FormCollaborationUser extends SharedDocumentUser {


    public setValues(values: IValues) {
        let newDocument = this.getDocument() as IFormCollaborationData;
        console.log("New Document", newDocument);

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
}