import type { IValues } from '../BaseCollection.js';
import type { IField } from '../Field.js';
import type { FieldPath, IValidationOptions } from '../../schemas/ISchema.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import { hidOf, isOfType } from '../../utils/helper.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Field from '../Field.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import Resolver from '../../resolver/Resolver.js';
import { fieldTypeOf } from 'herp-types';

/**
 * @file The referenceMultiple field type (`references`). Its value is the hid of one record, and that
 * record may be of any of the allowed types. It takes a hid, a HerpId, a populated record or the
 * storage's `{_type, _objectId, _document}` shape, and refuses a type it does not list. A populated
 * record (or `_document`) is staged in the Resolver cache only for a build that asks for it
 * (`primeResolver`: server code building a record it loaded itself), only once its type is allowed,
 * and only when it is the record the value names; what a request carries never is.
 */

export interface IFieldReferenceMultiple extends IField {
    defaultValue?: string;
    references: Array<{
        type: string;
        path?: FieldPath;
    }>;
}

/**
 * A field handling string values
 *
 * @class FieldReference
 * @extends {Field}
 */
export default class FieldReferenceMultiple extends Field {
    static fieldType = 'referenceMultiple';
    static fieldInformation = { label: "Reference Multiple", description: "References to multiple content types" };

    public readonly storageType = StorageTypes.Reference;
    declare public readonly defaultValue: string;

    private _references: IFieldReferenceMultiple["references"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__referenceMultiple").toString()),
            fieldType: Joi.string().valid('referenceMultiple').required(),
            defaultValue: Joi.string().optional(),
            references: Joi.array().items(Joi.object({
                type: Joi.string().required(),
                path: Joi.string().optional(),
            })),
        })
        .id('FieldReferenceMultiple');

    static schema = new SchemaStarter(fieldTypeOf(FieldReferenceMultiple.fieldType), FieldReferenceMultiple.schemaRaw);

    /**
     * Creates an instance of FieldReference.
     * @param {IFieldReference)} field configuration of the fields behavior
     * @memberof FieldReference
     */
    constructor(field: IFieldReferenceMultiple) {
        super(field, FieldReferenceMultiple.schema);
        this._references = field.references;
    }

    public get referenceTo() {
        return this._references;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     * It only validates the data structure and not the integrity
     * 
     * The values can be the following format:
     *     { _hid: "string", ...} <-- populated value with _hid from both directions
     *     _hid <-- as value from herp
     *      {type: "string", id: "string"} <-- another _hid format to be more flexible in storage saving like mongodb
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {ReferenceValues}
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
            this.defaultValue !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        if (value === undefined && this.optional) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // Validate data
        const idObjectValidator = Joi.object({
            _type: Joi.string(),
            _objectId: Joi.alternatives(Joi.string(), Joi.object({_bsontype: Joi.string(), id: Joi.binary()})),
            _model: Joi.string().optional(),
            _document: Joi.any().optional(),
        });


        // validate data — output is a primitive Hid string. The populated record a value carries is
        // staged below, once the type is known to be allowed.
        let hidString: string;
        let populated: IValues | undefined;
        if (value && (typeof value === "string" || value instanceof String)) {
            // Accept primitive hid strings and legacy String-wrapper
            // instances (the old ReferenceValue shape).
            const hid = new HerpId(String(value));
            hidString = hid.toString();
        } else if (value && isOfType<IValues>(value, "_hid")) {
            hidString = String(value._hid);
            populated = value;
        } else if (value instanceof HerpId) {
            hidString = value.toString();
        } else if (typeof value === "object") {
            const validate = idObjectValidator.validate(value);
            if (!validate.error) {
                hidString = new HerpId(value["_type"], value["_objectId"]).toString();
                const doc = value["_document"];
                // Only a `_document` that is the record `_type` and `_objectId` name.
                if (doc && typeof doc === "object" && doc.constructor.name === "Object" && hidOf(doc) === hidString) {
                    populated = doc as IValues;
                }
            } else {
                throw new ValidationError({
                    path: this._path,
                    message: "This value is not an id or the populated content of the reference - " + validate.error.message,
                });
            }
        } else {
            throw new ValidationError({
                path: this._path,
                message: `The value "${String(value)}" is not an id or the populated content of the reference`,
                value,
            });
        }

        // Validate if Type is in references list
        if (!this._references.some((ref => ref.type === new HerpId(hidString).getType()))) {
            throw new ValidationError({
                path: this._path,
                message:`The reference to the type ${hidString} is not allowed.`,
            });
        }

        // Staged for the next resolve only for server code that loaded the record: a request's copy
        // would stand in for the stored one for every later reader.
        if (populated && validationOptions.primeResolver === true) {
            Resolver.primeRaw(hidString, populated);
        }

        return hidString;
    }

    public getDefinition(): IFieldReferenceMultiple {
        return {
            ...super.getDefinition(),
            fieldType: FieldReferenceMultiple.fieldType,
            defaultValue: this.defaultValue,
            references: this._references,
        };
    }
}
