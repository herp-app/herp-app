import type { IValues } from '../BaseCollection.js';
import type { FieldPath, IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldReference as IFieldReferenceBase, Hid } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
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
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';

/**
 * @file The single reference field: stores the hid of a record of one type (`reference.type`).
 *
 * A hid or a populated record of another type is a mismatch. In this release a write only REPORTS it
 * (`_isReferencedType`, once per reference type, path (list positions and map keys aside) and foreign type) and
 * takes the value as it always did: a hid string or HerpId is rewritten into the field's type, a populated record keeps its
 * own hid but is not primed into the Resolver cache. A populated record of the referenced type is primed only for a build
 * that asks for it (`primeResolver`: server code building a record it loaded itself), never for what a request carries.
 * Refusing it follows once the known writers of
 * foreign hids are fixed and the production logs stay clean — the calculator app stored hids of
 * inquiry positions in a field referencing order positions, which the rewrite turned into references
 * to nothing. That step is switching on `REFUSE_FOREIGN_TYPES`, a one-line change.
 */


/**
 * Whether a write with a hid of another type than `reference.type` is refused (ValidationError)
 * instead of reported. Off while known writers of such hids are being fixed; switching it on is the
 * whole enforcement step.
 */
const REFUSE_FOREIGN_TYPES = false;

/**
 * Modes that read stored data back instead of writing it. A stored value can carry a stale prefix
 * (an entity renamed after the record was written), which its writer cannot fix — so a read neither
 * reports nor refuses a foreign type, it only keeps such a record out of the Resolver cache.
 */
const READ_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead];

/** Bound of the foreign-type reports per process, so a broken import cannot flood the system log. */
const MAX_FOREIGN_TYPE_REPORTS = 200;

/**
 * Longest hid, type or path a foreign-type report takes into its key and its log line. A populated
 * record's `_hid` (and a map key in the path) is whatever the writer sent.
 */
const MAX_REPORTED_LENGTH = 200;

/** `text` cut to `MAX_REPORTED_LENGTH`, marked with an ellipsis when it was longer. */
function clipReported(text: string): string {
    return text.length > MAX_REPORTED_LENGTH ? `${text.slice(0, MAX_REPORTED_LENGTH)}…` : text;
}


export interface IFieldReference extends OverrideKeys<IFieldReferenceBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    reference: {
        type: string;
        filter?: string;
    };
}> {}


/**
 * A field handling string values
 *
 * @class FieldReference
 * @extends {Field}
 */
export default class FieldReference extends Field {
    static fieldType: IFieldReference["fieldType"] = 'reference';
    static fieldInformation = { label: "Reference", description: "A reference to another content type" };

    public readonly storageType = StorageTypes.Reference;
    declare public readonly defaultValue: string;

    /** The foreign-type mismatches already reported (`_reportForeignType`), for the process lifetime. */
    private static readonly _reportedForeignTypes = new Set<string>();

    private _type: string;
    private _filter?: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__reference").toString()),
            fieldType: Joi.string().valid('reference').required(),
            defaultValue: Joi.string().optional(),
            reference: Joi.object({
                type: Joi.string().label("Type").meta({
                    fieldType: "reference", 
                    reference: {type: "Entity"}
                }),
                // JSON-serialized IFilter string; condition values may hold
                // `{{...}}` herp-expressions resolved client-side at runtime.
                // The designer renders this through the real filter builder
                // and derives `filterSchema` LIVE from the sibling
                // `reference.type` (see ReferenceChooserButton). Deliberately
                // NO `bindSetting: { from: "reference.type", into: "filterSchema" }`
                // here: bindDependentSettings hides a bound setting while its
                // source is empty, which would drop this definition — and with
                // it the form atom carrying a stored filter — whenever
                // `reference.type` is not set yet.
                filter: Joi.string().optional().label("Filter").meta({
                    fieldType: "filter",
                }),
            }),
        })
        .id('FieldReference');

    static schema = new SchemaStarter(fieldTypeOf(FieldReference.fieldType), FieldReference.schemaRaw);

    /**
     * Creates an instance of FieldReference.
     * @param {IFieldReference)} field configuration of the fields behavior
     * @memberof FieldReference
     */
    constructor(field: IFieldReference) {
        super(field, FieldReference.schema);
        this._type = field.reference.type;
        this._filter = field.reference.filter;
    }

    public get referenceTo(): string {
        return this._type;
    }

    public get filter(): string {
        return this._filter;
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


        // skip validating undefined value when field is optional
        if (!value && this.optional) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // skip validating undefined value when validation mode is special
        if (!value &&  [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) > -1) {
            return undefined;
        }

        // validate data — output is a primitive Hid<T> string. An embedded {_hid, ...} object that
        // server code loaded itself (`primeResolver`) is forwarded to the Resolver cache, so
        // downstream code that calls `Resolver.resolve(type, hid)` doesn't have to re-fetch it.
        let hidString: string;
        if (value && (typeof value === "string" || value instanceof String)) {
            // Accept primitive hid strings and legacy String-wrapper
            // instances (the old ReferenceValue shape).
            hidString = this._toHidString(String(value), value, validationOptions);
        } else if (value && isOfType<IValues>(value, "_hid")) {
            hidString = String(value._hid);
            // Only a record of the referenced type is primed: one of another type must not reach the
            // Resolver cache through a field that does not vouch for it. And only for server code
            // that loaded the record: a request's copy would stand in for the stored one.
            if (this._isReferencedType(hidString, hidString, value, validationOptions) && validationOptions.primeResolver === true) {
                Resolver.primeRaw(hidString, value);
            }
        } else if (typeof value === "object") {
            // case it is an ObjectID-like type with a toString
            hidString = this._toHidString(value.toString(), value, validationOptions);
        } else {
            throw new ValidationError({
                path: this._path,
                message: `The value "${String(value)}" is not an id or the populated content of the reference`,
                value,
            });
        }

        return hidString;
    }

    /**
     * A reference value must carry a real id: `HerpId` rejects anything that is
     * not a 24-hex ObjectId, but as a BSONError without any field context — a
     * plain label or a stale token stored in a reference would surface as a
     * bare "input must be a 24 character hex string" server error. Name the
     * field and the value instead, as every other validation failure does.
     *
     * A bare ObjectId (what the database stores) takes the field's type. So does
     * a hid of another type — `HerpId` keeps only the hex part — which is why
     * such a hid goes through `_isReferencedType`.
     */
    private _toHidString(candidate: string, value: unknown, validationOptions: IValidationOptions): string {
        let hidString: string;
        try {
            hidString = new HerpId(this._type, candidate).toString();
        } catch {
            throw new ValidationError({
                path: this._path,
                message: `The value "${candidate}" is not a valid reference id (expected ${this._type}.<24 hex characters>)`,
                value,
            });
        }
        this._isReferencedType(candidate, hidString, value, validationOptions);
        return hidString;
    }

    /**
     * Whether `hid` is of the referenced type (an order offered as a customer is not). A hid without
     * a type part and a field without a reference type have nothing to compare. On a write a
     * mismatch is reported and the value kept (`stored` is what the field makes of it); with
     * `REFUSE_FOREIGN_TYPES` it is refused instead. A read only gets the answer (see `READ_MODES`).
     */
    private _isReferencedType(hid: string, stored: string, value: unknown, validationOptions: IValidationOptions): boolean {
        const foreignType = hidType(hid);
        if (!this._type || !foreignType || foreignType === this._type) {
            return true;
        }
        if (READ_MODES.includes(validationOptions.validationMode)) {
            return false;
        }
        if (REFUSE_FOREIGN_TYPES) {
            throw new ValidationError({
                path: this._path,
                message: `The value "${hid}" references ${foreignType}, but this field references ${this._type}`,
                value,
            });
        }
        this._reportForeignType(hid, foreignType, stored, validationOptions.keyValuePaths ?? []);
        return false;
    }

    /**
     * Puts a foreign-type write in the system log, once per reference type, path and foreign type for
     * the process lifetime (a bulk write of one mismatch is one line), at most
     * `MAX_FOREIGN_TYPE_REPORTS` of them. A list stamps each item's position into the path, a
     * key-value field each entry's key (the segment right after one of `keyValuePaths`); the key
     * leaves both out, so the entries of one list or map share a report instead of using up the
     * bound. Hids, types and paths go into key and line cut to `MAX_REPORTED_LENGTH`.
     */
    private _reportForeignType(hid: string, foreignType: string, stored: string, keyValuePaths: ReadonlyArray<FieldPath>): void {
        const reported = FieldReference._reportedForeignTypes;
        const path = this._path.join(".");
        const isMapKey = (position: number) => keyValuePaths.some(container =>
            container.length === position && container.every((segment, index) => segment === this._path[index]));
        const fieldPath = this._path.map((segment, position) => /^\d+$/.test(segment) || isMapKey(position) ? "*" : segment).join(".");
        const key = `${this._type}\n${clipReported(fieldPath)}\n${clipReported(foreignType)}`;
        if (reported.has(key) || reported.size >= MAX_FOREIGN_TYPE_REPORTS) {
            return;
        }
        reported.add(key);
        const last = reported.size === MAX_FOREIGN_TYPE_REPORTS ? " Further mismatches are not reported until the next restart." : "";
        SystemLogMessageService.getInstance().log({
            message: `The reference field [${clipReported(path)}] references ${this._type}, but was given "${clipReported(hid)}" of ${clipReported(foreignType)}; it is stored as "${clipReported(stored)}". A later release refuses such values.${last}`,
            variant: "warning",
            source: "server",
            category: "data",
            readableOnUi: false,
        });
    }

    public getDefinition(): IFieldReference {
        return {
            ...super.getDefinition(),
            fieldType: FieldReference.fieldType,
            defaultValue: this.defaultValue,
            reference: {
                type: this._type,
                filter: this._filter,
            },
        };
    }
}
