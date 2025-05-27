import * as _ from "lodash";
import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import FieldUnknown from "../fields/fields/FieldUnknown";
import FormCollaboration2, { IFormCollaboration2 } from "./FormCollaboration2";
import FieldDocument from "../fields/fields/FieldDocument";
import { IFieldDocument } from "herp-types";

/**
 * A Schema that handles Forms
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class FormCollaboration2Schema extends Schema {

    constructor() {
        super("FormCollaboration");

        this.setField("initialValues", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "initialValues",
            label: "Initial Values",
            optional: true,
        }));

        this.setField("renderedFields", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "renderedFields",
            label: "Rendered Fields",
            optional: true,
        }));

        this.setField("collaborators", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "collaborators",
            label: "Collaborators",
            optional: true,
        }));

        this.setField("meta", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "meta",
            label: "Meta",
            optional: true,
        }));
    }

    /**
     *  Builds an Form instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Form}
     * @memberof FormSchema
     */
    build(data: IFormCollaboration2, dataBeforeUpdate?: IValues): FormCollaboration2 {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new FormCollaboration2(fieldsValues.values as IFormCollaboration2, this);
    }
}