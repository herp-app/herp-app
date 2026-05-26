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
            for (const [fieldName, fieldData] of Object.entries(this._document["renderedFields"] as Record<string, any>)) {
                if (!fieldData["excluded"] && "value" in fieldData) {
                    _.set(output, fieldName, fieldData["value"]);
                }
            }
        }
        return output as F;
    }

    public alterDocument(doc: Partial<F>) {
        if (this.isLeft) return;
        if (this._document && this._document["renderedFields"]) {
            if (this._alterDocumentTimeout) {
                clearTimeout(this._alterDocumentTimeout);
                this._alterDocumentTimeout = undefined;
            }
            this._alterDocumentTimeout = setTimeout(() => {
                if (!this.isLeft) {
                    this._socket.emit("set-values", doc);
                }
            }, 200);
        }
    }


}