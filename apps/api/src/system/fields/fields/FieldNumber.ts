import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import type { IField } from '../Field.js';
import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions } from '../../schemas/ISchema.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import type { IFieldNumber as IFieldNumberBase, IFieldNumberOptions } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import { resolve as resolveExpression, hasExpressions, parse } from "herp-expressions";
import type { ResolverContext } from "herp-expressions";
import { counterNamesOf, drawCounters, type IPreparedCounters } from '../../counters/counterDraws.js';

/**
 * @file The number field. A string default with expressions is resolved when the record is
 * written; `{{index(name)}}` in it (kanban weights) draws a counter number in the write's
 * preparation pass.
 */


export interface IFieldNumber extends OverrideKeys<IFieldNumberBase, IField<IFieldNumberOptions>> {}


/**
 * A field handling number values
 *
 * @export
 * @class FieldNumber
 * @extends {Field}
 */
export default class FieldNumber extends Field implements IFieldWithPreparation {
    static fieldType = 'number';
    static fieldInformation = { label: "Number", description: "A numeric field with optional min/max constraints" };

    public readonly storageType = StorageTypes.Number;
    declare public readonly defaultValue: number | string;
    declare public readonly options: IFieldNumber["options"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__number").toString()),
            fieldType: Joi.string().valid('number').required().label("Field Type"),
            defaultValue: Joi.alternatives([Joi.number().optional(), Joi.string().optional()]).optional().label("Default Value"),
            options: Field.schemaOptions.keys({
                min: Joi.number().optional().label("Minimum"),
                max: Joi.number().optional().label("Maximum"),
            }),
        })
        .id('FieldNumber');

    static schema = new SchemaStarter(fieldTypeOf(FieldNumber.fieldType), FieldNumber.schemaRaw);

    /**
     * Creates an instance of FieldNumber.
     * @param {IFieldNumber)} field configuration of the fields behavior
     * @memberof FieldNumber
     */
    constructor(field: IFieldNumber) {
        super(field, FieldNumber.schema);
    }

    /** The counters the string default draws from; empty for plain or counter-free defaults. */
    private _counterNames(): Array<string> {
        if (typeof this.defaultValue !== "string" || !hasExpressions(this.defaultValue)) { return []; }
        return this._defaultCounters ??= counterNamesOf(parse(this.defaultValue));
    }
    private _defaultCounters?: Array<string>;

    /**
     * Draws the numbers of a counter default (`{{index(name)}}`) for a write that stores the
     * record — only when the field has no value on either side, the same gate `validate` applies.
     * Every other pass draws nothing, and `validate` then leaves the field empty.
     */
    public async prepare({ values, valuesBefore, path, allocateCounters }: IFieldPreparation): Promise<IPreparedCounters | undefined> {
        if (allocateCounters !== true) { return undefined; }
        const names = this._counterNames();
        if (names.length === 0) { return undefined; }
        const fieldPath = path ?? this._path;
        const ownKey = fieldPath[fieldPath.length - 1] ?? this.name;
        if (values?.[ownKey] !== undefined || valuesBefore?.[ownKey] !== undefined) { return undefined; }
        return drawCounters(names);
    }

    private _generateDefaultValue(format: string, validationOptions: IValidationOptions): number | undefined {
        if (!format) { return 1; }

        // No herp-expression in the string → take it as a literal number.
        if (!hasExpressions(format)) {
            const literal = Number(format);
            return Number.isFinite(literal) ? literal : 1;
        }

        // Resolve via herp-expressions. {{index(name)}} takes the number the
        // write's preparation pass drew; without one (a read, a dry-run) the
        // field stays empty instead of showing a number that is never stored.
        let indices: Record<string, number> | undefined;
        if (this._counterNames().length > 0) {
            const prepared = validationOptions.prepared?.get(this._path.join("/")) as IPreparedCounters | undefined;
            if (!prepared) { return undefined; }
            indices = prepared.indices;
        }
        const ctx: ResolverContext = { indices };
        const resolved = resolveExpression(format, ctx);
        const num = Number(resolved as string | number);
        return Number.isFinite(num) ? num : 1;
    }

    /** A counter default (`{{index(name)}}`) draws a number; a literal default is a plain default. */
    public get generatesValue(): boolean {
        return this._counterNames().length > 0;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldNumber
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is protected
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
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
            validationMode !== ValidationMode.update &&
            this.defaultValue !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            if (typeof this.defaultValue === "string") {
                return this._generateDefaultValue(this.defaultValue, validationOptions);
            }
            return this.defaultValue;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.number();

        // min value option is set:
        if (this.options?.min) {
            joi = joi.min(this.options.min);
        }

        // max value option is set:
        if (this.options?.max) {
            joi = joi.max(this.options.max);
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
            joi = joi.optional().allow(null);
        }

        // validation
        let output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path, 
                message: output.error.details[0].message,
            });
        }
        output = output.value;

        return output;
    }

    public getDefinition(): IFieldNumber {
        return {
            ...super.getDefinition(),
            fieldType: FieldNumber.fieldType,
            defaultValue: this.defaultValue,
            options: this.options,
        };
    }
}
