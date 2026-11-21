import type { IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldFilter as IFieldFilterBase, Hid } from "herp-types";
import { fieldTypeOf } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../../utils/TypescriptHelpers.js";
import Joi from "joi";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

/**
 * @file The filter field type. Its value is a query filter.
 */


export interface IFieldFilter extends OverrideKeys<MakeHidOptional<IFieldFilterBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}



/**
 * A field handling string values
 *
 * @export
 * @class FieldFilter
 * @extends {Field}
 */
export default class FieldFilter extends Field {

    static fieldType: IFieldFilter["fieldType"] = "filter";
    static fieldInformation = { label: "Filter", description: "A query filter field" };

    public readonly storageType = StorageTypes.String;
    declare public readonly defaultValue: string;
    /** The content type the filter is built against. A literal `Content__b__e`
     *  for a fixed entity, OR a herp-expression resolved against `formValues`
     *  (client-side) so a filter can bind to a dynamic sibling entity — e.g. a
     *  timeline plug-in source: `{{context(formValues:./entity)}}`. */
    public readonly filterSchema: string;
    /** Allow herp-expressions (pill / data input) inside the filter values.
     *  Field-level opt-in so a single filter can enable it without turning on
     *  data input for the whole form; falls back to the form config otherwise. */
    public readonly allowDataInput?: boolean;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__filter").toString()),
        fieldType: Joi.string().valid('filter').required(),
        filterSchema: Joi.string(),
        allowDataInput: Joi.boolean().optional(),
        defaultValue: Joi.string().optional(),
    }).id('FieldFilter');

    static schema = new SchemaStarter(fieldTypeOf(FieldFilter.fieldType), FieldFilter.schemaRaw);


    /**
     * Creates an instance of FieldString.
     * @param {IFieldFilter)} field configuration of the fields behavior
     * @memberof FieldString
     */
    constructor(field: IFieldFilter) {
        super(
            field, 
            FieldFilter.schema,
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
            joi = joi.optional().allow('');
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

        return output;
    }


    public getDefinition(): IFieldFilter {
        return {
            ...super.getDefinition(),
            fieldType: FieldFilter.fieldType,
            filterSchema: this.filterSchema,
            allowDataInput: this.allowDataInput,
            defaultValue: this.defaultValue,
        };
    }
}