import * as _ from "lodash";
import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import FieldString from "../fields/fields/FieldString";
import FieldReference, { IFieldReference } from "../fields/fields/FieldReference";
import FieldMultiple from "../fields/fields/FieldMultiple";
import ReferenceValue from "../fields/fields/ReferenceValue";
import FormCollaboration, { IFormCollaboration } from "./FormCollaboration";
import { IFieldDocument } from "../fields/fields/FieldDocument";
import FieldUnknown from "../fields/fields/FieldUnknown";

/**
 * A Schema that handles Forms
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class FormCollaborationSchema extends Schema {

    constructor() {
        super("FormCollaboration");

        this.setField("type", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "type",
            label: "Type",
        }));

        this.setField("collaborationId", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "collaborationId",
            label: "Collaboration ID",
        }));

        this.setField("initialContent", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "initialContent",
            label: "Initial Content",
            optional: true,
        }));

        this.setField("form", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form this collaboration is going on",
            reference: {
                type: "Form",
            }
        }));

        const userReference: IFieldDocument = {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "document",
            name: "contextEvent",
            label: "Context Event",
            fields: {
                user: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "reference",
                    name: "userReference",
                    label: "User",
                    description: "A Reference field for users",
                    reference: {
                        type: "Content__system__users",
                    }
                } as IFieldReference
            }
        };


        this.setField("presence", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "presence",
            label: "Presence users",
            description: "Users currently working with this collaboration",
            items: userReference,
            options: {
                _hid: "",
                min: 0,
            },
        }));


        this.setField("collaborators", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "collaborators",
            label: "Collaborated users",
            description: "Users already changed content in the form",
            items: userReference,
            options: {
                _hid: "",
                min: 0,
            },
        }));


        this.setField("contextEvents", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "contextEvents",
            label: "Context Events",
            description: "Changes of the content user made during collaboration",
            options: {
                _hid: "",
                min: 0,
            },
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "contextEvent",
                label: "Context Event",
                fields: {
                    source: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "source",
                        label: "Source",
                    },
                    type: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "type",
                        label: "Type",
                    },
                    fieldPath: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "multiple",
                        name: "fieldPath",
                        label: "FieldPath",
                        options: {
                            min: 0,
                        },
                        items: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: "string",
                            name: "path",
                            label: "Path",
                        },
                    },
                    schemaPath: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "multiple",
                        name: "schemaPath",
                        label: "SchemaPath",
                        optional: true,
                        items: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: "string",
                            name: "path",
                            label: "Path",
                        },
                    },
                    userId: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "userId",
                        label: "User hID",
                        optional: true,
                    },
                    value: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "unknown",
                        name: "value",
                        label: "Value",
                        optional: true,
                    },
                    selectedKey: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "unknown",
                        name: "selectedKey",
                        label: "selectedKey",
                        optional: true,
                    }
                }
            },
        }));
    }

    /**
     *  Builds an Form instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Form}
     * @memberof FormSchema
     */
    build(data: IFormCollaboration, dataBeforeUpdate?: IValues): FormCollaboration {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new FormCollaboration(fieldsValues.values as IFormCollaboration, this);
    }
}