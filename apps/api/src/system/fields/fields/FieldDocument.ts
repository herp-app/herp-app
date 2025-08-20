import * as Joi from "joi";
import Field from "../Field";
import Schema from "../../schemas/Schema";
import  { FieldPosition, IFieldWithSubFields, ISchema, IValidationOptions, ValidationMode } from "../../schemas/ISchema";
import SchemaStarter from "../../schemas/SchemaStarter";
import { IValues } from "../BaseCollection";
import ValidationError from "../../schemas/ValidationError";
import FieldString from "./FieldString";
import FieldBoolean from "./FieldBoolean";
import FieldSchema from "./FieldSchema";
import FieldMultiple from "./FieldMultiple";
import { StorageTypes } from "../../../adapters/MongoAdapter";
import FieldDate from "./FieldDate";
import FieldEnumeration from "./FieldEnumeration";
import FieldNumber from "./FieldNumber";
import FieldPassword from "./FieldPassword";
import FieldSerial from "./FieldSerial";
import FieldHid from "./FieldHid";
import FieldKeyValue from "./FieldKeyValue";
import FieldService from "../FieldService";
import FieldReference from "./FieldReference";
import FieldReferenceMultiple from "./FieldReferenceMultiple";
import ReferenceValue from "./ReferenceValue";
import { IFieldDocument as IFieldDocumentBase } from 'herp-types';
import { OverrideKeys } from '../../utils/TypescriptHelpers';
import HerpId from "../../utils/idProvider/IdProvider";

type KeyValue = {[key: string]: string | ReferenceValue};

export interface IFieldDocument extends OverrideKeys<IFieldDocumentBase, {
    bundle: string | ReferenceValue<"Bundle">;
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
    public readonly storageType = StorageTypes.Object;
    private _fields: Schema;
    public readonly defaultValue: IFieldDocument["defaultValue"];
    
    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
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

    static schema = new SchemaStarter("Field__" + FieldDocument.fieldType, FieldDocument.schemaRaw);
    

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
                if (typeof fieldConfiguration === "object" && !(fieldConfiguration instanceof ReferenceValue)) {
                    schemaDefinitionToLoad[fieldName] = fieldConfiguration;
                    continue;
                }
                
                const fieldInstance = FieldService.getInstance().getFieldById(field.fields[fieldName].toString());
                if (!fieldInstance) {
                    throw Error(`The field ${fieldName} with reference to ${field.fields[fieldName].toString()} is not available. Maybe this field does not exist or the loading order is wrong.`);
                }
                schemaDefinitionToLoad[fieldName] = fieldInstance.values;
            }
            
            const schemaName = (field._hid + "__fields").replace(/__/g, "_").replace(".", "_");
            this._fields = new Schema(schemaName).load(schemaDefinitionToLoad);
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

        for (const [fieldName, id] of Object.entries(this.values.fields)) {
            if (typeof id === "string") {
                this.values.fields[fieldName] = new ReferenceValue(id.toString());
            }
        }
    }

    public get fields () {
        return this._fields;
    }


    public protect(fieldPath?: FieldPosition): this {
        const newField = this;
        if (!fieldPath) {
            newField._protected = true;
        } else {
            newField._fields = newField._fields.protectField(fieldPath);
        }
        return newField;
    }


    public forbid(fieldPath?: FieldPosition) {
        if (!fieldPath) {
            this._forbidden = true;
        } else {
            this.fields.forbidField(fieldPath);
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
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?:unknown): unknown {
        const { validationMode, schemaCache } = validationOptions;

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

            const schemaName = (this._hid + "__fields2").replace(/__/g, "_").replace(".", "_");
            
            if (schemaCache) {
                let schema = schemaCache.getSchema(schemaName);
                    if (!schema) {
                        schema = new Schema(schemaName).load(this._fields.getDefinition());
                        schemaCache.setSchema(schema);
                    }
                output =  schema.setPath(this._path).build(value as IValues, valueBeforeUpdate as IValues, validationOptions).values;
            }

            if (!schemaCache) {
                output = new Schema(schemaName).setPath(this._path).load(this._fields.getDefinition()).build(value as IValues, valueBeforeUpdate as IValues, validationOptions).values;
            }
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