import type { IValues } from "../fields/BaseCollection.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { IFormFieldState } from "herp-types";
import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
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
            optional: true,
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

        this.setField("initialContent", new FieldUnknown({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "unknown",
            name: "initialContent",
            label: "Initial Content",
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
    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): FormCollaborationData {
        let initialData: IFormCollaborationData = {
            initialContent: {},
            collaborators: [],
            renderedFields: {},
        };

        if (data.renderedFields && typeof data.renderedFields !== "object") {
            throw new ValidationError({
                message: "renderedFields not an object",
                path: ["renderedFields" ]
            });
        }


        let fieldsValues = super.build(data, dataBeforeUpdate ?? initialData, options).values as IFormCollaborationData;

        if (data.renderedFields && typeof data.renderedFields === "object") {
            fieldsValues.renderedFields = {};
            for (const [path, value] of Object.entries(data.renderedFields)) {
                try {
                    // A state's `_hid` is the FIELD's hid — pass-through client
                    // data. It must not run through the schema: designer-minted
                    // hids (`Field.workflow_<x>`, workflow task forms) are not
                    // ObjectId-based and would throw, silently dropping the
                    // whole entry (edits then never reach the other clients).
                    // Re-attached unchanged — a schema-minted fresh hid would
                    // put permanent noise into every patch diff.
                    const { _hid, ...state } = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
                    const fieldState = this._renderedFieldsSchema.build(state, undefined, {keepEmptyValues: true, validationMode: options?.validationMode});
                    const cloned = fieldState.cloneValues() as unknown as IFormFieldState;
                    if (_hid !== undefined) {
                        (cloned as unknown as { _hid: unknown })._hid = _hid;
                    }
                    fieldsValues.renderedFields[path] = cloned;
                } catch (e) {
                    console.log("Validation error", e);
                }
            }
        }



        return new FormCollaborationData(fieldsValues, this);
    }
}