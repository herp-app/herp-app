import type { IValues } from '../BaseCollection.js';
import type { IField } from '../Field.js';
import type { FieldPath, IValidationOptions } from '../../schemas/ISchema.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import Joi from "joi";
import * as Mongoose from 'mongoose';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import { hidOf, isOfType } from '../../utils/helper.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Field from '../Field.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import Resolver from '../../resolver/Resolver.js';
import { fieldTypeOf, referenceMultipleAccepts, referenceMultipleAcceptsAnyContent } from 'herp-types';

/**
 * @file The `referenceMultiple` field: one reference whose target may be a record of one of several
 * types. Its value is the hid of that record. It is stored as `{ _objectId, _document, _type, _model }`
 * (see MongoAdapter) and takes that shape, a hid, a HerpId or a populated record. Without `references`
 * (unset or empty) it accepts a record of any content entity that has a content schema. Listed types
 * narrow it to exactly those (`referenceMultipleAccepts`, shared with the web). Only a write checks
 * the type, a read takes the stored reference as it is. An empty value ('' for a new row of a list,
 * or null) of an optional field, or on a read or an update, is no reference.
 * A populated record (or `_document`) is staged in the Resolver cache only for a build that asks for
 * it (`primeResolver`: server code building a record it loaded itself), only when its type is
 * allowed, and only when it is the record the value names. What a request carries never is.
 */

/**
 * The validation modes that read a stored value: they take the stored reference as it is, so a
 * `references` list narrowed later, or an entity that went away, never makes a record unreadable.
 */
const READ_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead];

/** The modes an empty value of a required field is no reference in, as with FieldReference. */
const EMPTY_TOLERANT_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.update, ...READ_MODES];

/** Whether a value is a BSON ObjectId — the stored `_objectId` (by its BSON tag, so any bson copy counts). */
function isObjectId(value: unknown): boolean {
    if (value instanceof Mongoose.Types.ObjectId) { return true; }
    const tag = typeof value === "object" && value !== null ? (value as { _bsontype?: unknown })._bsontype : undefined;
    return tag === "ObjectId" || tag === "ObjectID";
}

export interface IFieldReferenceMultiple extends IField {
    defaultValue?: string;
    /** The types a value may reference. Unset or empty: any content entity. */
    references?: Array<{
        type: string;
        path?: FieldPath;
    }>;
}

/**
 * A field holding one reference to a record of one of several types.
 *
 * @class FieldReferenceMultiple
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
            // Unset or empty: any content entity.
            references: Joi.array().items(Joi.object({
                type: Joi.string().required(),
                path: Joi.string().optional(),
            })).optional(),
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

    /** The listed types; empty when the field accepts any content entity. */
    public get referenceTo(): NonNullable<IFieldReferenceMultiple["references"]> {
        return this._references ?? [];
    }

    /** Whether no type is listed, so a record of any content entity is accepted. */
    public get acceptsAnyContent(): boolean {
        return referenceMultipleAcceptsAnyContent(this._references);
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

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // An empty value is no reference: '' is what a form seeds a new row of a list with, and a
        // list drops an item that validates to nothing. Optional, or on a read or an update, as
        // with FieldReference — a required field still refuses it on creation.
        if (!value && (this.optional || EMPTY_TOLERANT_MODES.includes(validationMode))) {
            return undefined;
        }

        // Validate data. The stored `_objectId` is a BSON ObjectId: validated as a Joi object, Joi
        // wrote its keys back onto a copy and threw on the getter-only `_bsontype`, so every read
        // of a stored value through the schema failed — it is checked as it is instead.
        const idObjectValidator = Joi.object({
            _type: Joi.string(),
            _objectId: Joi.alternatives(Joi.string(), Joi.any().custom((id: unknown, helpers) => isObjectId(id) ? id : helpers.error("any.invalid"))),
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
                hidString = new HerpId(value["_type"], String(value["_objectId"])).toString();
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

        // The type must be listed, or be any content entity when none is listed. A read takes the
        // stored reference as it is: the type was checked when it was written.
        const typeAllowed = referenceMultipleAccepts(this._references, new HerpId(hidString).getType());
        if (!typeAllowed && !READ_MODES.includes(validationMode)) {
            throw new ValidationError({
                path: this._path,
                message: this.acceptsAnyContent
                    ? `The reference ${hidString} is no content record.`
                    : `The reference to the type ${hidString} is not allowed.`,
            });
        }

        // Naming no type, any content type passes — also one without a content schema (a removed
        // entity, an app no longer installed): such a link reads back as its bare hid (see the
        // storage adapter's populate). Refusing it here broke every later update of a record that
        // holds one, since an update validates the whole record again.

        // Staged for the next resolve only for server code that loaded the record: a request's copy
        // would stand in for the stored one for every later reader. A read of a type the field no
        // longer lists keeps its hid but is not staged.
        if (populated && typeAllowed && validationOptions.primeResolver === true) {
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
