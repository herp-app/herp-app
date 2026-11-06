import type { FieldPath, IFieldWithSubFields, ISchema, IValidationOptions } from '../../schemas/ISchema.js';
import type { IValues } from '../BaseCollection.js';
import type { IFieldBlock as IFieldBlockBase } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import Joi from "joi";
import Field from '../Field.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import FieldString from './FieldString.js';
import FieldBoolean from './FieldBoolean.js';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import FieldMultiple from './FieldMultiple.js';
import FieldSchema from './FieldSchema.js';
import FieldDate from './FieldDate.js';
import FieldEnumeration from './FieldEnumeration.js';
import FieldNumber from './FieldNumber.js';
import FieldPassword from './FieldPassword.js';
import FieldSerial from './FieldSerial.js';
import FieldHid from './FieldHid.js';
import SchemaBase, { type ISchemaOptions } from '../../schemas/SchemaBase.js';
import FieldKeyValue from './FieldKeyValue.js';
import { getFieldServiceInstance } from '../fieldServiceAccessor.js';
import FieldReference from './FieldReference.js';
import FieldReferenceMultiple from './FieldReferenceMultiple.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Schema from '../../schemas/Schema.js';
import type { Hid } from "herp-types";

/**
 * @file The block field: a value selects exactly one of the block's branches (its own
 * sub-fields, e.g. a view type or a menu action arm) and is validated through a single-branch schema.
 * A value naming anything but one of the block's own branches is refused, by rule and
 * path — the refusal never quotes the value. A branch picked without any value yet stays picked.
 */

export interface IFieldBlock extends OverrideKeys<MakeHidOptional<IFieldBlockBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    fields: ISchema;
}> {}

/**
 * A field for selecting a predefined of fields. It is for the selection box in the browser to select a specific field (e.g. Headline, Text...).
 *
 * @export
 * @class FieldBlock
 * @extends {Field}
 */
export default class FieldBlock extends Field implements IFieldWithSubFields {
    public readonly storageType = StorageTypes.Object;

    static fieldType: IFieldBlock["fieldType"] = 'block';
    static fieldInformation = { label: "Block", description: "A selection box for predefined field sets" };

    declare public readonly defaultValue: IFieldBlock["defaultValue"];
    public readonly _fields: Schema;
    private readonly _schemaOptions: ISchemaOptions;

    private static _schemaRaw: Joi.ObjectSchema | null = null;
    static get schemaRaw(): Joi.ObjectSchema {
        if (!FieldBlock._schemaRaw) {
            FieldBlock._schemaRaw = Field.schemaRaw
                .keys({
                    _hid: Joi.string().default(() => new HerpId("Field__block").toString()),
                    fieldType: Joi.string().valid('block').required(),
                    defaultValue: Joi.object().optional(),
                    fields: Joi.object()
                        .required()
                        .keys()
                        .pattern(
                            /./,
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
                                Joi.link('#FieldDocument'),
                                Joi.link('#FieldBlock'),
                            ),
                        )
                        .min(1)
                        .required(),
                    unique: Joi.forbidden(),
                })
                .id('FieldBlock');
        }
        return FieldBlock._schemaRaw;
    }

    private static _schema: SchemaBase | null = null;
    static get schema(): SchemaBase {
        if (!FieldBlock._schema) {
            FieldBlock._schema = new SchemaStarter(fieldTypeOf(FieldBlock.fieldType), FieldBlock.schemaRaw);
        }
        return FieldBlock._schema;
    }

    /**
     * Creates an instance of FieldBlock.
     * @param {IFieldBlock} field configuration of the fields behavior
     * @memberof FieldBlock
     */
    constructor(field: IFieldBlock, schemaOptions: ISchemaOptions = { generateHid: false }) {
        super(field, FieldBlock.schema);
        this._schemaOptions = schemaOptions;

        try {
            const schemaName = (field._hid + "__fields").replace(/__/g, "_").replace(".", "_");
            if (!field._hid) {
                console.log("Field fail", field);
            }
            let schemaDefinitionToLoad: ISchema = {};
            for (const [fieldName, fieldConfiguration] of Object.entries(field.fields)) {
                // Populated IField object (typeof object, not a String wrapper).
                if (fieldConfiguration && typeof fieldConfiguration === "object" && !(fieldConfiguration instanceof String)) {
                    schemaDefinitionToLoad[fieldName] = fieldConfiguration;
                    continue;
                }

                const hid = String(field.fields[fieldName]);
                const fieldInstance = getFieldServiceInstance().getFieldById(hid);
                if (!fieldInstance) {
                    throw Error(`The field ${fieldName} with reference to ${hid} is not available. Maybe this field does not exist or the loading order is wrong.`);
                }

                schemaDefinitionToLoad[fieldName] = fieldInstance.values;
            }

            this._fields = new Schema(schemaName, schemaOptions).load(schemaDefinitionToLoad);
        } catch (e) {
            if (e instanceof ValidationError) {
                throw new ValidationError({
                    path: this._path,
                    message: e.message,
                    schemaName: e.schemaName,
                });
            }
            throw e;
        }

        // Normalize any String-wrapper sub-field references down to
        // primitives. Plain hid strings stay as-is; populated objects
        // remain untouched.
        for (const [fieldName, id] of Object.entries(this.values.fields)) {
            if (id != null && (typeof id === "string" || id instanceof String)) {
                this.values.fields[fieldName] = String(id);
            }
        }
    }

    public get fields () {
        return this._fields;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldBlock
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
            return this.defaultValue;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // output empty object when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return {};
        }

        // validate data
        const validKeys = Object.keys(this._fields.fields).reduce((collectedValidKeys, currentKey) => {
            collectedValidKeys[currentKey] = Joi.any();
            return collectedValidKeys;
        }, {});

        let joi = Joi.object().keys(validKeys);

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
            joi = joi.optional();
        }

        const joiValidation = joi.validate(value);

        let output = {};
        let subFieldOutput;
        
        if (value) {
            if (typeof value !== "object") {
                throw new ValidationError({
                    path: this._path,
                    message: '"value" must be an object naming one branch',
                });
            }

            subFieldOutput = Joi.array().max(1).validate(Object.keys(value).filter(key => key !== "_hid"));
            const blockKey = subFieldOutput.value[0];

            if (blockKey) {
                const branch = this._getBranch(blockKey);
                if (!branch) {
                    throw new ValidationError({
                        path: this._path, 
                        message: `The block ${blockKey} is not an option.`,
                    });
                }
                branch.validate(validationOptions, value[blockKey], this.defaultValue);
    
                output = this._getBranchSchema(blockKey, branch).setPath(this._path).build(value as IValues, valueBeforeUpdate as IValues, validationOptions).values;
                // A variant picked before any of its options is set (a view type without its display
                // yet) stays picked: built empty, it would drop out, and the choice with it.
                const picked = value[blockKey as keyof typeof value];
                if ((output as Record<string, unknown>)[blockKey] === undefined && picked && typeof picked === "object" && !Array.isArray(picked)) {
                    output = { ...output, [blockKey]: {} };
                }
            }

        }

        // Rules only, never the value: a refusal reaches logs and other readers than the one who sent it.
        if (subFieldOutput?.error) {
            throw new ValidationError({
                path: this._path,
                message: '"value" must name one branch only',
            });
        }
        if (joiValidation.error) {
            throw new ValidationError({
                path: this._path,
                message: joiValidation.error.message,
            });
        }

        if (joiValidation.value === undefined) {
            return undefined;
        }

        return output;
    }

    public getDefinition(): IFieldBlock {
        // The Schema constructor injects a synthetic `_hid` FieldHid with a
        // fresh random hid on every instantiation. It is not part of the
        // configured fields and must not be serialized — the designer would
        // treat the unstable hid as a brand-new field and try to create it.
        const { _hid, ...fields } = this._fields.getDefinition();
        return {
            ...super.getDefinition(),
            fieldType: FieldBlock.fieldType,
            defaultValue: this.defaultValue,
            fields,
        };
    }

    public getSubSchema(): Schema {
        return this.fields;
    }

    /**
     * The per-branch schemas `validate` builds a selected branch with,
     * constructed once per branch per instance and re-stamped with the
     * block's path per call (see FieldDocument._getValidationSchema).
     */
    private _branchSchemas = new Map<string, Schema>();

    /**
     * The branch a value's key selects, looked up among the block's OWN
     * branches only: a key the fields object merely inherits (`toString`,
     * `constructor`, `__proto__`) is no branch and is refused like any
     * unknown one instead of reaching a prototype member.
     */
    private _getBranch(blockKey: string): Field | undefined {
        const branches = this._fields.fields;
        return Object.hasOwn(branches, blockKey) ? branches[blockKey] : undefined;
    }

    private _getBranchSchema(blockKey: string, branch: Field): Schema {
        let schema = this._branchSchemas.get(blockKey);
        if (!schema) {
            const schemaName = (this._hid + "__" + blockKey).replace(/__/g, "_").replace(".", "_");
            const blockSchema: ISchema = {[blockKey]: branch.getDefinition()};
            schema = new Schema(schemaName, this._schemaOptions).load(blockSchema);
            this._branchSchemas.set(blockKey, schema);
        }
        return schema;
    }

    /**
     * The block validates its branch FIELDS directly against the internal
     * branch schema (not only through the per-branch schema copies built in
     * `validate`), so that schema has to move along with the block's own
     * position — otherwise nested branch fields keep root-relative paths and
     * report errors (and read `prepared` results) at the wrong place.
     */
    public setPath(path: FieldPath): void {
        super.setPath(path);
        this._fields.setPath(path);
    }
}
