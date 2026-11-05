import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldSecret as IFieldSecretBase, Hid } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The `secret` field: a password or key that lives in the secret store, never in the record.
 * The field only checks the shape of what a write sends and always answers undefined, so nothing of
 * it reaches the database. The content resolver carries out the operations after the record is
 * written and adds the status to reads (system/secrets/contentSecrets.ts).
 */

export interface IFieldSecret extends OverrideKeys<IFieldSecretBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** What a write may send: an operation, the status a read showed (keep), or nothing (keep). */
const writeValue = Joi.alternatives().try(
    Joi.object({ $secret: Joi.string().valid('set').required(), value: Joi.string().min(1).required() }),
    Joi.object({ $secret: Joi.string().valid('clear').required() }),
    Joi.object({ $secretStatus: Joi.string().valid('set', 'unreadable').required() }),
);

export default class FieldSecret extends Field {
    // Declared like a string column for the database schema, but the field never writes a value.
    public readonly storageType = StorageTypes.String;

    static fieldType: IFieldSecret["fieldType"] = 'secret';
    static fieldInformation = { label: "Secret", description: "A password or key, kept encrypted in the secret store and never shown" };

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__secret").toString()),
            fieldType: Joi.string().valid('secret').required(),
            // A default would be a secret in the yml.
            defaultValue: Joi.forbidden(),
        })
        .id('FieldSecret');

    static schema = new SchemaStarter("Field__" + FieldSecret.fieldType, FieldSecret.schemaRaw);

    constructor(field: IFieldSecret) {
        super(field, FieldSecret.schema);
        // Always sensitive: every exit that strips credentials (read mask, content bus, versions,
        // search, timelines) and the redacted validation errors apply without further code.
        this._sensitive = true;
    }

    /**
     * Checks the shape of a write and answers undefined in every mode. A required secret is
     * checked by the content resolver on create, because the update path rebuilds the record in
     * create mode without its secrets.
     */
    public validate(validationOptions: IValidationOptions, value?: unknown): unknown {
        const { validationMode } = validationOptions;
        if (
            value === undefined
            || value === null
            || validationMode === ValidationMode.read
            || validationMode === ValidationMode.saveRead
            || validationMode === ValidationMode.saveLoad
        ) {
            return undefined;
        }
        if (writeValue.validate(value).error) {
            throw new ValidationError({
                path: this._path,
                message: 'A secret takes { $secret: "set", value } or { $secret: "clear" }',
            });
        }
        return undefined;
    }

    public getDefinition(): IFieldSecret {
        return {
            ...super.getDefinition(),
            fieldType: FieldSecret.fieldType,
            sensitive: true,
        } as IFieldSecret;
    }
}
