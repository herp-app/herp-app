import type { FieldPosition, IFieldWithSubFields, ISchema, IValidationOptions} from "../../schemas/ISchema.js";
import type { IValues } from "../BaseCollection.js";
import type { IFieldDocument as IFieldDocumentBase } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import Field from "../Field.js";
import Schema from "../../schemas/Schema.js";
import  { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import FieldString from "./FieldString.js";
import FieldBoolean from "./FieldBoolean.js";
import FieldSchema from "./FieldSchema.js";
import FieldMultiple from "./FieldMultiple.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import FieldDate from "./FieldDate.js";
import FieldEnumeration from "./FieldEnumeration.js";
import FieldNumber from "./FieldNumber.js";
import FieldPassword from "./FieldPassword.js";
import FieldSerial from "./FieldSerial.js";
import FieldHid from "./FieldHid.js";
import FieldKeyValue from "./FieldKeyValue.js";
import { getFieldServiceInstance } from "../fieldServiceAccessor.js";
import FieldReference from "./FieldReference.js";
import FieldReferenceMultiple from "./FieldReferenceMultiple.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import type { Hid } from "herp-types";

/**
 * @file The document field type. Its value is a nested object with sub-fields of its own.
 */

type KeyValue = {[key: string]: string | Hid<"Field">};

export interface IFieldDocument extends OverrideKeys<IFieldDocumentBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    fields: ISchema | KeyValue;
}> {}

/**
 * A field handling sub documents
 *
 * @export
 * @class FieldDocument
 * @extends {Field}
 */
export default class FieldDocument extends Field implements IFieldWithSubFields {

    static fieldType: IFieldDocument["fieldType"] = "document";
    static fieldInformation = { label: "Document", description: "A nested object with sub-fields" };

    public readonly storageType = StorageTypes.Object;
    private _fields: Schema;
    declare public readonly defaultValue: IFieldDocument["defaultValue"];
    
    private static _schemaRaw: Joi.ObjectSchema | null = null;
    static get schemaRaw(): Joi.ObjectSchema {
        if (!FieldDocument._schemaRaw) {
            FieldDocument._schemaRaw = Field.schemaRaw.keys({
                _hid: Joi.string().default(() => new HerpId("Field__document").toString()),
                fieldType: Joi.string().valid('document').required(),
                fields: Joi.object().required().keys().pattern(/./,
                    Joi.alternatives(
                        FieldBoolean.schemaRaw,
                        FieldDate.schemaRaw,
                        FieldEnumeration.schemaRaw,
                        FieldMultiple.schemaRaw,
                        FieldNumber.schemaRaw,
                        FieldPassword.schemaRaw,
                        FieldSchema.schemaRaw,
                        FieldSerial.schemaRaw,
                        FieldString.schemaRaw,
                        FieldHid.schemaRaw,
                        FieldKeyValue.schemaRaw,
                        FieldReference.schemaRaw,
                        FieldReferenceMultiple.schemaRaw,
                        Joi.string(),
                        Joi.object().unknown(),
                        Joi.link("#FieldBlock"),
                        Joi.link("#FieldDocument"),
                    ),
                ).min(1).required(),
            }).id('FieldDocument');
        }
        return FieldDocument._schemaRaw;
    }

    private static _schema: SchemaStarter | null = null;
    static get schema(): SchemaStarter {
        if (!FieldDocument._schema) {
            FieldDocument._schema = new SchemaStarter(fieldTypeOf(FieldDocument.fieldType), FieldDocument.schemaRaw);
        }
        return FieldDocument._schema;
    }
    

    /**
     * Creates an instance of FieldDocument.
     * @param {IFieldDocument} field configuration of the fields behavior
     * @memberof FieldDocument
     */
    constructor(field: IFieldDocument) {
        super(
            field, 
            FieldDocument.schema,
        );

        try {
            let schemaDefinitionToLoad: ISchema = {};
            for (const [fieldName, fieldConfiguration] of Object.entries(field.fields)) {
                // Populated IField object (typeof object, not a String wrapper).
                // Hid strings — primitive or legacy String-wrapper — fall through
                // and trigger a FieldService lookup.
                if (fieldConfiguration && typeof fieldConfiguration === "object" && !(fieldConfiguration instanceof String)) {
                    schemaDefinitionToLoad[fieldName] = fieldConfiguration;
                    continue;
                }

                const hid = String(field.fields[fieldName]);
                const fieldInstance = getFieldServiceInstance().getFieldById(hid);
                if (!fieldInstance) {
                    throw Error(`The field ${fieldName} with reference to ${hid} is not available. Maybe this field does not exist or the loading order is wrong.`);
                }
                schemaDefinitionToLoad[fieldName] = fieldInstance.values;
            }

            const schemaName = (field._hid + "__fields").replace(/__/g, "_").replace(".", "_");
            this._fields = new Schema(schemaName, { generateHid: false }).load(schemaDefinitionToLoad);
        } catch (e) {
            if (e instanceof ValidationError) {
                throw new ValidationError({
                    path: this._path,
                    message: e.message,
                });
            }
            throw e;
        }

        // this field has no defaultValue. DefaultValues are declared in the subfields
        this.defaultValue = undefined;

        // After the Hid-string refactor, `values.fields` stays as a flat
        // record of hid strings — no need to rewrap into ReferenceValue.
        // Only normalize actual string-likes; leave embedded IField
        // objects and null/undefined untouched (the old code coerced
        // those via `String()` which produced the literal "null" /
        // "undefined" strings).
        for (const [fieldName, id] of Object.entries(this.values.fields)) {
            if (typeof id === "string" || id instanceof String) {
                this.values.fields[fieldName] = String(id);
            }
        }
    }

    public get fields () {
        return this._fields;
    }

    /**
     * The schema `validate` builds sub-documents with, constructed once per
     * instance. It is a copy of `_fields` (fresh Field instances from the
     * definitions) whose path is re-stamped per call — the same document
     * field validates at different positions, e.g. inside a multiple. The
     * re-stamp is cheap; rebuilding the schema — every sub-field through
     * getFieldInstance and Joi — was not, and it happened on every read of
     * every document field that arrived without a SchemaCache.
     */
    private _validationSchema?: Schema;

    private _getValidationSchema(): Schema {
        if (!this._validationSchema) {
            const schemaName = (this._hid + "__fields").replace(/__/g, "_").replace(".", "_");
            this._validationSchema = new Schema(schemaName, { generateHid: false }).load(this._fields.getDefinition());
        }
        return this._validationSchema;
    }


    public protect(fieldPath?: FieldPosition): this {
        const newField = this;
        if (!fieldPath) {
            newField._protected = true;
        } else {
            newField._fields = newField._fields.protectField(fieldPath);
            newField._validationSchema = undefined;
        }
        return newField;
    }


    public forbid(fieldPath?: FieldPosition) {
        if (!fieldPath) {
            this._forbidden = true;
        } else {
            this.fields.forbidField(fieldPath);
            this._validationSchema = undefined;
        }
    }


    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof Field
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

        // its a non changing update - no value should be updated
        if (
            validationMode === ValidationMode.update 
            && value === undefined 
            && valueBeforeUpdate !== undefined
        ) {
            return valueBeforeUpdate;
        }

        // this field is  protected
        if (
            validationMode === ValidationMode.update 
            && this._protected 
            && valueBeforeUpdate !== undefined
        ) {
            return valueBeforeUpdate;
        }

        // this field is forbidden but on update return the value before
        if (
            this._forbidden 
            && validationMode === ValidationMode.update 
            && valueBeforeUpdate !== undefined ) {
            return valueBeforeUpdate;
        }

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // this field should be reset
        if (
            validationMode === ValidationMode.update 
            && value === null
        ) {
            return undefined;
        }

        // output empty object when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return {};
        }


        // validate data
        let joi = Joi.object().unknown();

        // this field is required
        if (
            (validationMode !== ValidationMode.update && validationMode !== ValidationMode.saveLoad)
            && this.optional !== true
        ) {
            joi = joi.required();
        }

        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && value === undefined
            && this.optional !== true
        ) {
            throw new ValidationError({
                path: this._path, 
                message: "This field is required",
            });
        }


        // validation
        let output = {};

        if (value) {
            const joiValidation = joi.validate(value);
            if (joiValidation.error) {
                throw new ValidationError({
                    path: this._path, 
                    message: "FieldDocument: " + joiValidation.error.details[0].message,
                });
            }

            output = this._getValidationSchema().setPath(this._path).build(value as IValues, valueBeforeUpdate as IValues, validationOptions).values;
        }
        
        if (Object.keys(output).length === 0) {
            return undefined;
        }

        return output;
    }



    public getDefinition(): IFieldDocument {
        return {
            ...super.getDefinition(),
            defaultValue: this.defaultValue,
            fieldType: FieldDocument.fieldType,
            fields: this.values.fields as KeyValue,
        };
    }

    public getSubSchema(): Schema {
        return this.fields;
    }
}