import type { IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldHid as IFieldHidBase, Hid } from "herp-types";
import { fieldTypeOf } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../../utils/TypescriptHelpers.js";
import Joi from "joi";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";

/**
 * @file The hid field type. Its value is the identifier of a record. It is made on creation when
 * none is given, and an update keeps it.
 */


export interface IFieldHid extends OverrideKeys<MakeHidOptional<IFieldHidBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}



/**
 * A field handling string values
 *
 * @export
 * @class FieldString
 * @extends {Field}
 */
export default class FieldHid extends Field {

    static fieldType: IFieldHid["fieldType"] = "hid";
    static fieldInformation = { label: "ID", description: "An identifier field" };

    public readonly storageType = StorageTypes.String;
    declare public readonly defaultValue: string;
    public readonly idType: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__hid").toString()),
        fieldType: Joi.string().valid('hid').required(),
        defaultValue: Joi.string().optional(),
        idType: Joi.string().required(),
    }).id('FieldHid');

    static schema = new SchemaStarter(fieldTypeOf(FieldHid.fieldType), FieldHid.schemaRaw);


    /**
     * Creates an instance of FieldString.
     * @param {IFieldString)} field configuration of the fields behavior
     * @memberof FieldString
     */
    constructor(field: IFieldHid) {
        super(
            field, 
            FieldHid.schema,
        );

        this.idType = field.idType;
    }


    /** A required hid is generated when missing, never filled from a default. */
    public get generatesValue(): boolean {
        return true;
    }

    /**
     * Validates and returns the new hid. This field is auto protected and generate a new hid on creation without values.
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof Field
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?:unknown): unknown {
        const { validationMode } = validationOptions;
        
        // this field is  protected
        if (validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }
        

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // no value is given
        if (value === undefined) {
            if (this.optional) {
                return undefined;
            }
            return new HerpId(this.idType).toString();
        }

        try {
            if (typeof value === "string") {
                const newId = new HerpId(value);
                return newId.toString();
            } else if (typeof value === "object" && value["_objectId"] && value["_type"] ) {
                return new HerpId(value["_type"], value["_objectId"]);
            } else {
                throw new ValidationError({
                    path: this._path,  
                    message: "The format of the id is not valid",
                    value,
                });
            }
        } catch (e) {
            throw new ValidationError({
                path: this._path,  
                message: e.message,
                value,
            });
        }

    }


    public getDefinition(): IFieldHid {
        return {
            ...super.getDefinition(),
            fieldType: FieldHid.fieldType,
            defaultValue: this.defaultValue,
            idType: this.idType,
        };
    }
}