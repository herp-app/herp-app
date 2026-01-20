import HerpConnect from "../HerpConnect.js";
import _ from "lodash";
import SharedDocument from "./SharedDocument.js";

export default class FormCollaboration<F = unknown> extends SharedDocument {

    private _alterDocumentTimeout: NodeJS.Timeout | undefined = undefined;


    constructor(private _collaborationId: string, _connector: HerpConnect) {
        super(`/formCollaboration/${_collaborationId}`, _connector, {presence: true});
    }

    
    /**
     * returns plain object value without field meta data
     */
    public getDocument(): F {
        let output = {};
        if (this._document && this._document["renderedFields"]) {
            for (const [fieldName, fieldData] of Object.entries(this._document["renderedFields"])) {
                if (!fieldData["excluded"] && fieldData["value"]) {
                    _.set(output, fieldName, fieldData["value"]);
                }
            }
        }
        return output as F;
    }

    public alterDocument(doc: Partial<F>) {
        if (this._document && this._document["renderedFields"]) {
            if (this._alterDocumentTimeout) {
                clearTimeout(this._alterDocumentTimeout);
                this._alterDocumentTimeout = undefined;
            }
            this._alterDocumentTimeout = setTimeout(() => {
                const formDocument = structuredClone(this._document);
                this.applyValues(doc, null, formDocument);
                this.update(formDocument);
            }, 200);
            
        }
    }

    private applyValues(value: unknown, parentKey: string | null = null, formDocument: unknown) {
        if (_.isArray(value)) {
            value.forEach((item, index) => {
                const arrayKey = `${parentKey}.${index}`;
                this.applyValues(item, arrayKey, formDocument);
            });
            return;
        }
            
        if (_.isPlainObject(value)) {
            _.forOwn(value, (childValue, key) => {
                const path = parentKey ? `${parentKey}.${key}` : key;
                this.applyValues(childValue, path, formDocument);
            });
            return;
        }


        if (parentKey && formDocument["renderedFields"] && formDocument["renderedFields"][parentKey]) {
            const field = formDocument["renderedFields"][parentKey];

            if (!field.excluded) {
                field.value = value;
                field.changed = true;
                field.touched = true;
            }
        }
    }


}