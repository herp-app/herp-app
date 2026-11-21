import type { IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldHid as IFieldHidBase, Hid } from "herp-types";
import { fieldTypeOf } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../../utils/TypescriptHelpers.js";
import Joi from "joi";
import { hidType, parseContentType } from "herp-types";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";

/**
 * @file The hid field type. Its value is the identifier of a record (`_hid`, `<type>.<24 hex>`). It
 * is made on creation when none is given, and an update keeps it. The `_hid` a content schema mints
 * its records' ids with (`recordIdentity`) names the record's own type on every write: a content
 * record is stored in the collection of its type under the hex of its hid, so a hid of another type
 * would make it claim a type it is not stored as — and a populated record is judged by the type its
 * hid names (PermissionChecker). A create, an update without a stored hid and a build without a mode
 * refuse one with a ValidationError; an update writes the record at its address (its type, its
 * stored hex), also one stored under another type before; a read takes what is stored. Every other
 * hid is taken as it comes: a filter's condition on `_hid`, a nested document's or a list item's own
 * id, and a configuration's, which is found by its hid in its registry (its hid is its address).
 */

export interface IFieldHid extends OverrideKeys<MakeHidOptional<IFieldHidBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** How a hid field is used, beyond its definition. */
export interface IFieldHidOptions {
    /**
     * The field is the identity of the records of the schema that mints it (Schema's own `_hid`
     * with `generateHid`). Not part of the definition: a field built from the definition (a
     * filter's condition on `_hid`) identifies no record.
     */
    recordIdentity?: boolean;
}

/** The modes that write what the field returns. */
const WRITE_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.create, ValidationMode.update];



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
    /** Whether this field is a content record's own id, which names the record's type (see validate). */
    private readonly _identifiesContent: boolean;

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
    constructor(field: IFieldHid, options: IFieldHidOptions = {}) {
        super(
            field, 
            FieldHid.schema,
        );

        this.idType = field.idType;
        this._identifiesContent = options.recordIdentity === true && parseContentType(field.idType) !== undefined;
    }


    /** A required hid is generated when missing, never filled from a default. */
    public get generatesValue(): boolean {
        return true;
    }

    /**
     * Validates and returns the new hid. This field is auto protected and generate a new hid on creation without values.
     * A content record's own id names its type on every write (see the @file note): an update
     * returns the stored hid at the record's address, a create (or an update without a stored hid)
     * refuses a given hid of another type.
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof Field
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // this field is  protected: an update keeps the stored hid, a content record's at its address
        if (validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return this._identifiesContent ? this._atOwnType(valueBeforeUpdate) : valueBeforeUpdate;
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

        let hid: string | HerpId;
        try {
            if (typeof value === "string") {
                hid = new HerpId(value).toString();
            } else if (typeof value === "object" && value["_objectId"] && value["_type"] ) {
                hid = new HerpId(value["_type"], value["_objectId"]);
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

        if (this._identifiesContent && WRITE_MODES.includes(validationMode)) {
            const type = hid instanceof HerpId ? hid.getType() : hidType(hid);
            if (type !== this.idType) {
                throw new ValidationError({
                    path: this._path,
                    message: `The id "${String(hid)}" names the type "${type}": a record of ${this.idType} is identified by an id of its own type`,
                    value,
                });
            }
        }
        return hid;
    }

    /**
     * A content record's stored hid at its address: its own type with the stored hex, which is the
     * record's `_id`. Differs from the stored hid only for a record stored under another type (a
     * create that took a client's `_hid` before the check above), which so gets its own type back.
     */
    private _atOwnType(stored: unknown): unknown {
        const text = typeof stored === "string" ? stored : stored instanceof HerpId ? stored.toString() : undefined;
        if (text === undefined || hidType(text) === this.idType) {
            return stored;
        }
        try {
            return new HerpId(this.idType, text).toString();
        } catch {
            return stored;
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