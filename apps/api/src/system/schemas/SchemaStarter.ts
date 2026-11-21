
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPosition, ISchema } from "./ISchema.js";
import SchemaBase, { type ISchemaOptions } from "./SchemaBase.js";
import Joi from "joi";
import HerpId from "../utils/idProvider/IdProvider.js";
import BaseCollection from "../fields/BaseCollection.js";
import ValidationError from "./ValidationError.js";
import _ from 'lodash';
import { fieldTypeOf } from "herp-types";

/**
 * @file SchemaStarter is a schema made from a Joi object. Field classes use it for their own config
 * schema, because a full Schema would import them in a loop.
 */

/**
 * @file The joi-backed schema of the field definitions (each field type's `schema`): builds a
 * definition, on an update merged onto the stored one — a list in the update replaces the stored
 * list, a key left out keeps its stored value — and describes the joi structure as a herp schema.
 */

/**
 * `_.mergeWith` customizer: a list replaces the list it is merged onto instead of merging into it
 * by index — copied, as `_.merge` copies, so the built definition shares nothing with its sources.
 */
function replaceArrays(_target: unknown, source: unknown): unknown {
    return Array.isArray(source) ? _.cloneDeep(source) : undefined;
}

/**
 * A Schema variant only handles schema structure with a joi object. This is needed to break self calling class loop
 *
 * @export
 * @class SchemaStarter
 * @extends {SchemaBase}
 */
export default class SchemaStarter extends SchemaBase {

    validationObject: Joi.ObjectSchema;

    private _protected: Array<FieldPosition> = [];

    /**
     * Creates an instance of SchemaStarter.
     * @param {Joi.ObjectSchema} joi takes a joi object to declare the schema structure
     * @memberof SchemaStarter
     */
    constructor (name: string, joi: Joi.ObjectSchema, options?: ISchemaOptions) {
        super(name, options);
        const generateHid = options?.generateHid ?? true;

        const fieldHid = Joi.string().pattern(/^[A-Z][A-Za-z_]*\.[a-f0-9]{24}$/);

        if (generateHid) {
            fieldHid.default(new HerpId(name).toString()).required();
        }


        this.validationObject = joi.keys({
            _hid: fieldHid,
        });
    }



    /**
    * Builds a BaseCollection instance containing this schema and the given data
    *
    * @param {IValues} data a javascript data object with the same structure as this schema
    * @return {*}  {BaseCollection}
    * @memberof SchemaStarter
     */
    build(data: IValues, dataBeforeUpdate?: IValues): BaseCollection {
        // add hid if not present
        if (!data._hid && !dataBeforeUpdate) {
            data._hid = new HerpId(this.name).toString();
        } else if (data._hid) {
            //  hid is present so set to string format
            if (data._hid instanceof HerpId) {
                data._hid = data._hid.toString();
            }
        } else if (!data._hid && dataBeforeUpdate._hid) {
            data._hid = dataBeforeUpdate._hid;
        }

        // in case of an update
        if (dataBeforeUpdate) {
            // merge unset fields in data from dataBeforeUpdate. A list sent replaces the stored
            // one: merged index by index, it could never shrink or be emptied ([A, B] + [B] gave
            // [B, B], [A] + [] gave [A]) — a field's `references`, `units`, `allowedTerms` …
            data = _.mergeWith({}, dataBeforeUpdate, data, replaceArrays);

            // override protected values from dataBeforeUpdate to data
            for (const protectedPath of this._protected) {
                if (_.has(dataBeforeUpdate, protectedPath)) {
                    _.set(data, protectedPath, _.get(dataBeforeUpdate, protectedPath));
                }
            }
        }
        
        const result = this.validationObject.validate(data, {stripUnknown: true});

        if (result.error) {
            throw new ValidationError({
                path: [], 
                message: result.error.details[0].message,
                schemaName: this.name,
                value: data,
            });
        } else {
            return new BaseCollection(result.value, this);
        }
    }

    public forbidField(fieldPath: FieldPosition) {
        this.validationObject = this.validationObject.fork(fieldPath, (schema) => schema.strip());
    }


    /**
     * Protects a field value that can not be overwritten via update anymore
     *
     * @param {FieldPosition} fieldPath a path of the field to protect. Deep schema fields can be selected by chaining with a dot. e.g. field1.subfield1
     * @memberof Schema
     */
    public protectField(fieldPath: FieldPosition): this {
        if (this._protected.indexOf(fieldPath) === -1) {
            this._protected.push(fieldPath);
        }
        return this;
    }


    /**
     * Transforms a joi schema to a herp schema definition
     *
     * @return {*}  {ISchema}
     * @memberof SchemaStarter
     */
    getDefinition(): ISchema {
        let schema: ISchema = {};

        let joiDescription = this.validationObject.describe();

        const runner = (joiField: Joi.Description, fieldName: string): IField => {
            let field: IField;

            let fieldType = joiField.type;

            if (joiField.metas && joiField.metas[0].fieldType) {
                fieldType = joiField.metas[0].fieldType;
            }

            switch (fieldType) {
                case "object":
                    field = {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: fieldName,
                        fieldType: "document",
                        label: joiField.flags && joiField.flags["label"] ? joiField.flags["label"] :  fieldName,
                        fields: {}
                    };
                    if (joiField.keys) {
                        for (const [subFieldName, fieldDescription] of Object.entries(joiField.keys)) {
                            field.fields[subFieldName] = runner(fieldDescription, subFieldName); 
                        }
                    }

                    break;

                case "keyValue":
                    field = {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: fieldName,
                        fieldType: "keyValue",
                        label: joiField.flags && joiField.flags["label"] ? joiField.flags["label"] :  fieldName,
                        items: runner(joiField?.patterns[0].schema, "item"),
                    };
                    break;


                case "array":
                    field = {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: fieldName,
                        fieldType: "multiple",
                        label: joiField.flags && joiField.flags["label"] ? joiField.flags["label"] :  fieldName,
                        items: {},
                    };

                    if (joiField.items && Array.isArray(joiField.items) && joiField.items.length > 0) {
                        field.items = runner(joiField.items[0], "items"); 
                    }
                    break;


                default:
                    field = {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: fieldName,
                        fieldType: fieldType,
                        label: joiField.flags && joiField.flags["label"] ? joiField.flags["label"] :  fieldName,
                    };
            }

            // hid field
            if (fieldName === "_hid") {
                field.fieldType = "hid";
                field.label = "hERP ID";
            }

            // optional
            field.optional = joiField.flags && joiField.flags["presence"] && joiField.flags["presence"] === "optional" ? true : false;

            // description
            if (joiField.flags && joiField.flags["description"]) {
                field.description = joiField.flags["description"];
            }

            // carry over widget references and field metadata from metas
            if (joiField.metas) {
                for (const meta of joiField.metas) {
                    if (meta.defaultInputWidget) {
                        field.defaultInputWidget = meta.defaultInputWidget;
                    }
                    if (meta.defaultDisplayWidget) {
                        field.defaultDisplayWidget = meta.defaultDisplayWidget;
                    }
                    if (meta.reference) {
                        (field as any).reference = meta.reference;
                    }
                    if (meta.expressions) {
                        field.expressions = meta.expressions;
                    }
                    if (meta.bindSetting) {
                        // Settings-form dependency: the consumer (the attribute
                        // manager) copies the CURRENT value of the sibling
                        // setting `from` into this definition at `into` before
                        // rendering — e.g. an allowed-terms picker bound to the
                        // vocabulary the entry itself selects.
                        field.bindSetting = meta.bindSetting;
                    }
                }
            }

            field._hid = new HerpId(fieldTypeOf(field.fieldType)).toString();
            return field;
        };

        // Start the value with the root layer
        for (const [fieldName, fieldDescription] of Object.entries(joiDescription.keys)) {
            if ((fieldDescription as any).flags?.presence === 'forbidden') { continue; }
            schema[fieldName] = runner(fieldDescription, fieldName);
        }
        
        return schema;
    }
    
}