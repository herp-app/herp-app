import type { IValues } from '../BaseCollection.js';
import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import type { IFieldReferenceBackwards as IFieldReferenceBackwardsBase, Hid, IListSort } from 'herp-types';
import { fieldTypeOf, hidType } from 'herp-types';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import { consoleError, isOfType } from '../../utils/helper.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import Resolver from '../../resolver/Resolver.js';

/**
 * @file The referenceBackwards field type. It is a virtual field and stores nothing. It lists the
 * records of another type (`reference.type`) whose reference (`reference.field`) points to this
 * record. The lookup of the storage fills it on a read, leaves soft-deleted records out and orders
 * them by `reference.sort`. A populated record goes into the Resolver cache only for a build that
 * asks for it (`primeResolver`: server code building what the lookup returned), and only when it
 * has the type the field reads back. What a request carries (a filter, a write) never goes there.
 */

export interface IFieldReferenceBackwards extends OverrideKeys<IFieldReferenceBackwardsBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    reference: {
        type: string;
        field: string;
        fieldKey: string;
        multiple: boolean;
        /** Order of the looked-up records (see IFieldReferenceBackwards in herp-types). */
        sort?: IListSort;
    };
}> {}

/** A sort key: a (dotted) field path, never an operator. */
const SORT_KEY = /^[A-Za-z_][\w.]*$/;

/** A sort as validated: Joi converts numeric strings (a text input sends "-1"), the lookup needs numbers. */
function sortDirections(sort: IListSort | undefined): IListSort | undefined {
    if (!sort) {
        return undefined;
    }
    return Object.fromEntries(Object.entries(sort).map(([key, direction]) => [key, Number(direction) === -1 ? -1 : 1]));
}

/**
 * A virtual reverse relationship
 *
 * @class FieldReferenceBackwards
 * @extends {Field}
 */
export default class FieldReferenceBackwards extends Field {
    static fieldType: IFieldReferenceBackwards["fieldType"] = 'referenceBackwards';
    static fieldInformation = { label: "Reference Backwards", description: "A virtual reverse relationship" };

    public readonly storageType = StorageTypes.Virtual;
    
    private _type: string;
    private readonly _referenceField: string;
    private readonly _fieldKey: string;
    private readonly _multiple: boolean;
    private readonly _sort?: IListSort;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__referenceBackwards").toString()),
            fieldType: Joi.string().valid('referenceBackwards').required(),
            reference: Joi.object({
                field: Joi.string(),
                type: Joi.string(),
                fieldKey: Joi.string(),
                multiple: Joi.boolean(),
                // Like a list sort (IListSort): a key is a field path of the referencing records,
                // never an operator. Checked as a rule, not as the pattern's key schema: a key the
                // pattern does not match would be stripped silently instead of refused.
                sort: Joi.object()
                    .pattern(Joi.string(), Joi.number().valid(1, -1))
                    .custom((value: Record<string, unknown>, helpers) =>
                        Object.keys(value).every((key) => SORT_KEY.test(key)) ? value : helpers.error("any.invalid"))
                    .optional()
                    .label("Sort")
                    .description("Order of the referencing records: a field key of theirs to 1 (ascending) or -1 (descending), e.g. sequence: 1")
                    .meta({ fieldType: "keyValue" }),
            }),
        })
        .id('FieldReferenceBackwards');

    static schema = new SchemaStarter(fieldTypeOf(FieldReferenceBackwards.fieldType), FieldReferenceBackwards.schemaRaw);

    /**
     * Creates an instance of FieldReference.
     * @param {IFieldReferenceBackwards} field configuration of the fields to reference back
     * @memberof FieldReferenceBackwards
     */
    constructor(field: IFieldReferenceBackwards) {
        super(field, FieldReferenceBackwards.schema);
        this._referenceField = field.reference.field;
        this._type = field.reference.type;
        this._fieldKey = field.reference.fieldKey;
        this._multiple = field.reference.multiple;
        this._sort = sortDirections(field.reference.sort);
    }

    public get referenceBackTo(): string {
        return this._type;
    }


    public get foreignFieldKey(): string {
        return this._fieldKey;
    }

    public get multiple(): boolean {
        return this._multiple;
    }

    /** Order of the looked-up records; undefined keeps the storage order. */
    public get sort(): IListSort | undefined {
        return this._sort;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     * It only validates the data structure and not the integrity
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
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is  protected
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
            this._referenceField !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            return this._referenceField;
        }



        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }


        // skip validating undefined value when field is optional
        if (value === undefined && this.optional) {
            return undefined;
        }

        // skip validating undefined value when validation mode is special
        if (value === undefined &&  [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) > -1) {
            return undefined;
        }

        // validate data — output is a primitive Hid string. A populated record server code loaded
        // itself (`primeResolver`) is forwarded to the Resolver cache.
        let hidString: string;
        if (value && (typeof value === "string" || value instanceof String)) {
            // Accept primitive hid strings and legacy String-wrapper
            // instances (the old ReferenceValue shape).
            const hid = new HerpId(this._type, String(value));
            hidString = hid.toString();
        } else if (value && isOfType<IValues>(value, "_hid")) {
            hidString = String(value._hid);
            if (validationOptions.primeResolver === true && hidType(hidString) === this._type) {
                void Resolver.primeCache(hidString, value).catch((e) => consoleError(e));
            }
        } else if (Array.isArray(value) && this._multiple && value.length === 1) {
            // 1:n backwards relationships are not implemented yet. See issue https://github.com/herp-app/herp-server/issues/220
            throw new ValidationError({
                path: this._path,
                message: "Backwards reference field works only inside a multiple field. Pleas fix your configuration",
                value,
            });
        } else if (typeof value === "object") {
            const hid = new HerpId(this._type, value.toString());
            hidString = hid.toString();
        } else {
            throw new ValidationError({
                path: this._path,
                message: "This value is not an id or the populated content of the reference",
                value,
            });
        }

        return hidString;
    }

    public getDefinition(): IFieldReferenceBackwards {
        return {
            ...super.getDefinition(),
            fieldType: FieldReferenceBackwards.fieldType,
            reference: {
                type: this._type,
                field: this._referenceField,
                fieldKey: this._fieldKey,
                multiple: this._multiple,
                ...this._sort ? { sort: this._sort } : {},
            },
        } as IFieldReferenceBackwards;
    }
}
