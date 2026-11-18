import type { IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldString as IFieldStringBase, Hid } from "herp-types";
import { fieldTypeOf } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import Joi from "joi";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { isColorValue, toColorValue } from "herp-types/utils";

/**
 * @file The string field type. Its value is text, also with line breaks. An option can check it as
 * an email, a url or a color when it is written. A color field turns an older MUI color name into
 * its herp-ui colour, also when the value is loaded.
 */



export interface IFieldString extends OverrideKeys<IFieldStringBase, {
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
export default class FieldString extends Field {

    static fieldType: IFieldString["fieldType"] = "string";
    static fieldInformation = { label: "Text", description: "A single-line text field" };

    public readonly storageType = StorageTypes.String;
    declare public readonly defaultValue: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__string").toString()),
        fieldType: Joi.string().valid('string').required().label("Field Type"),
        defaultValue: Joi.string().optional().label("Default Value"),
        options: Field.schemaOptions.keys({
            format: Joi.string().valid("email", "url", "color").optional().label("Format")
                .description("Normal-form validation: email (lowercased on write), url or color (#rrggbb, primary, secondary or a MUI color name)"),
        }),
    }).id('FieldString');

    static schema = new SchemaStarter(fieldTypeOf(FieldString.fieldType), FieldString.schemaRaw);


    /**
     * Creates an instance of FieldString.
     * @param {IFieldString)} field configuration of the fields behavior
     * @memberof FieldString
     */
    constructor(field: IFieldString) {
        super(
            field, 
            FieldString.schema,
        );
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

        // no value is given
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined  
            && value === undefined 
            && valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }

        // this field should be reset
        if (
            validationMode === ValidationMode.update 
            && value === null
        ) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.string();

        // Format is a NORMAL-FORM rule and applies on AUTHORING only — stored
        // legacy values ("www.firma.de", mixed-case mails) must stay readable
        // and get normalized on their next edit.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        const format = (this.options as { format?: string } | undefined)?.format;
        if (isAuthoring && format === "email") {
            // tlds:false — no TLD allow-list dependency; shape check only.
            joi = joi.email({ tlds: false }).lowercase();
        }
        if (isAuthoring && format === "url") {
            joi = joi.uri({ scheme: ["http", "https"] });
        }

        // this field is required
        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required();
        } else {
            joi = joi.optional().allow('').allow(null);
        }

        // validation
        let output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path, 
                message: output.error.details[0].message, 
                value,
            });
        }
        output = output.value;

        // A color is put into the style of chips and badges, so only the known
        // values may be written. Empty stays allowed: it means "no color". An older
        // MUI color name becomes its herp-ui colour first, also when it is loaded.
        const written: unknown = format === "color" ? toColorValue(output) : output;
        if (isAuthoring && format === "color" && typeof written === "string" && written !== "" && !isColorValue(written)) {
            throw new ValidationError({
                path: this._path,
                message: `"${written}" is not a color. Use #rrggbb, a herp colour like teal or grey, or info, success, warning or error.`,
                value,
            });
        }

        return written;
    }


    public getDefinition(): IFieldString {
        return {
            ...super.getDefinition(),
            fieldType: FieldString.fieldType,
            defaultValue: this.defaultValue,
        };
    }
}