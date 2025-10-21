import type { IValues } from "../fields/BaseCollection.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { IFormFieldState } from "herp-types";
import _ from 'lodash';
import Schema from "../schemas/Schema.js";
import FieldUnknown from "../fields/fields/FieldUnknown.js";
import FormCollaborationData from "./FormCollaborationData.js";
import ValidationError from "../schemas/ValidationError.js";

/**
 * A Schema that handles Forms
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class FormCollaborationDataSchema extends Schema {

    private _renderedFieldsSchema = new Schema("FieldDocument").load({
        changed: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "changed",
            label: "Field changed",
            defaultValue: false,
        },
        edits: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "edits",
            label: "Edits",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "editor",
                label: "Editor",
                fields: {
                    userId: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "userId",
                        label: "User ID",
                    }
                }
            },
        },
        error: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "error",
            label: "Error Text",
            optional: true,
        },
        errorShow: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "errorShow",
            label: "Show error",
            defaultValue: false,
        },
        excluded: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "excluded",
            label: "Excluded",
            description: "excluded in validation process",
        },
        focus: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "focus",
            label: "Focused Users",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "editor",
                label: "Editor",
                fields: {
                    userId: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "userId",
                        label: "User ID",
                    }
                }
            },
        },
        hid: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "hid",
            label: "Herp ID",
        },
        path: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "path",
            label: "Field Path",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "segment",
                label: "Path segment",
            },
        },
        schemaPath: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "schemaPath",
            label: "Schema Path",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "segment",
                label: "Path segment",
            },
        },
        touched: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "touched",
            label: "Touched",
            defaultValue: false,
        },
        field: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "field",
            label: "Field",
        },   
        initialValue: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "initialValue",
            label: "Initial Value",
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
    });

    constructor() {
        super("FormCollaborationData");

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
    build(data: IValues, dataBeforeUpdate?: IValues): FormCollaborationData {
        let initialData: IFormCollaborationData = {
            initialValues: {},
            collaborators: [],
            renderedFields: {},
        }

        if (data.renderedFields && typeof data.renderedFields !== "object") {
            throw new ValidationError({
                message: "renderedFields not an object",
                path: ["renderedFields" ]
            });
        }


        let fieldsValues = super.build(data, dataBeforeUpdate ?? initialData).values as IFormCollaborationData;

        if (data.renderedFields && typeof data.renderedFields === "object") {
            fieldsValues.renderedFields = {};
            for (const [path, value] of Object.entries(data.renderedFields)) {
                try {
                    const fieldState = this._renderedFieldsSchema.build(value, undefined, {keepEmptyValues: true});
                    fieldsValues.renderedFields[path] = fieldState.getValuesSave() as unknown as IFormFieldState;
                } catch (e) {
                    console.log("Validation error", e);
                }
            }
        }


        
        return new FormCollaborationData(fieldsValues, this);
    }
}