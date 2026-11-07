import type { IValues } from '../BaseCollection.js';
import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldAsset as IFieldAssetBase, Hid } from 'herp-types';
import { fieldTypeOf, hidType } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import { isOfType } from '../../utils/helper.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import Resolver from '../../resolver/Resolver.js';

/**
 * @file The asset field type. Its value is the hid of one asset of the configured asset type.
 * A populated asset is put into the Resolver cache only for a build that asks for it
 * (`primeResolver`: server code building a record it loaded itself), and only when it is an asset.
 */

/** Asset records live in the system assets content collection. */
const ASSET_CONTENT_TYPE = "Content__system__assets";


export interface IFieldAsset extends OverrideKeys<IFieldAssetBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}


/**
 * A file slot on an entity: a constrained, single-value reference to an
 * Asset of the configured AssetType. Stored value = an Asset hid string, so
 * populate/resolution ride the normal reference machinery — which AssetType
 * a slot accepts is enforced at upload/link time (AssetResolver), not here.
 * "Many files" is NOT a flag here — that's `FieldMultiple` with
 * `items: asset`, like every other repeated field type.
 */
export default class FieldAsset extends Field {
    static fieldType: IFieldAssetBase["fieldType"] = 'asset';
    static fieldInformation = { label: "Asset", description: "A file of a given asset type" };

    public readonly storageType = StorageTypes.Reference;
    declare public readonly defaultValue: undefined;

    private _assetType: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__asset").toString()),
            fieldType: Joi.string().valid('asset').required(),
            // Required: the upload widget stores a file under this type. Without one the field used to
            // load and then break its entity's content schema — as the item of a multiple field its
            // definition re-validates with an empty type, far from the field that lacks it.
            assetType: Joi.string().required().label("Asset type")
                .description("The kind of file this slot takes — an upload is stored as this asset type and checked against its allowed files.")
                .meta({
                    fieldType: "reference",
                    reference: { type: "AssetType" },
                }),
        })
        .id('FieldAsset');

    static schema = new SchemaStarter(fieldTypeOf(FieldAsset.fieldType), FieldAsset.schemaRaw);

    constructor(field: IFieldAsset) {
        super(field, FieldAsset.schema);
        this._assetType = String(field.assetType);
    }

    /** The AssetType hid this slot accepts. */
    public get assetType(): string {
        return this._assetType;
    }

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
        if (this._forbidden && validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // skip validating empty value when field is optional
        if (!value && this.optional) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // skip validating undefined value when validation mode is special
        if (!value && [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) > -1) {
            return undefined;
        }

        return this._toHidString(value, validationOptions);
    }

    /**
     * Normalize one stored item to an Asset hid string. A populated `{_hid, ...}` asset primes the
     * Resolver cache for a build that asks for it (same contract as FieldReference).
     */
    private _toHidString(value: unknown, validationOptions: IValidationOptions): string {
        if (value && (typeof value === "string" || value instanceof String)) {
            return new HerpId(ASSET_CONTENT_TYPE, String(value)).toString();
        }
        if (value && isOfType<IValues>(value, "_hid")) {
            const hidString = String(value._hid);
            if (validationOptions.primeResolver === true && hidType(hidString) === ASSET_CONTENT_TYPE) {
                Resolver.primeRaw(hidString, value);
            }
            return hidString;
        }
        if (value && typeof value === "object") {
            // case it is an ObjectID-like type with a toString
            return new HerpId(ASSET_CONTENT_TYPE, value.toString()).toString();
        }
        throw new ValidationError({
            path: this._path,
            message: `The value "${String(value)}" is not an asset id or a populated asset`,
            value,
        });
    }

    public getDefinition(): IFieldAsset {
        return {
            ...super.getDefinition(),
            fieldType: FieldAsset.fieldType,
            assetType: this._assetType as IFieldAsset["assetType"],
        };
    }
}
