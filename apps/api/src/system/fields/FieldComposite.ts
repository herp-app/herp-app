import type { IValues } from "./BaseCollection.js";
import type { ISchema as ISchemaInternal, IValidationOptions } from "../schemas/ISchema.js";
import type { IField } from "./Field.js";
import Field from "./Field.js";
import Schema from "../schemas/Schema.js";
import SchemaBase from "../schemas/SchemaBase.js";
import { ValidationMode } from "../schemas/ISchema.js";
import ValidationError from "../schemas/ValidationError.js";
import { StorageTypes } from "../../adapters/MongoAdapter.js";
import { fieldTypeOf, joinType } from "herp-types";

/**
 * @file The base class of the field types whose value is a fixed object with one level, such as
 * measure. The shape is a real sub-schema named `Field__<type>__components`.
 */

/**
 * Base for field types whose value is a FIXED, one-level object (`measure`,
 * later `localizedText`). The fixed shape is expressed as a real sub-schema,
 * which is what makes composites first-class everywhere without extra code:
 * the MongoAdapter builds a nested schema from `getSubSchema()`, filter
 * schemas register component paths (`price.amount`) with the component's
 * operator set via the `fields` in the definition, and populate/permission
 * walks recurse naturally.
 *
 * Subclasses load their shape once via {@link _loadSubSchema} and implement
 * {@link composeValue} for cross-component derivation (e.g. `baseAmount`).
 */
export default abstract class FieldComposite extends Field {

    public readonly storageType = StorageTypes.Object;

    private _subSchema: Schema;

    constructor(field: IField, schema: SchemaBase) {
        super(field, schema);
    }

    /** Load the fixed component schema. Call once from the subclass constructor. */
    protected _loadSubSchema(definition: ISchemaInternal): void {
        this._subSchema = new Schema(joinType(fieldTypeOf((this.constructor as typeof Field).fieldType), "components"), { generateHid: false })
            .load(definition);
    }

    public getSubSchema(): Schema {
        return this._subSchema;
    }

    /**
     * Cross-component step after the sub-schema validated the parts: derive
     * computed components, enforce rules only the whole value can express.
     */
    protected abstract composeValue(values: IValues, validationOptions: IValidationOptions): IValues;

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

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // no value is given
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
        ) {
            value = this.defaultValue;
        }

        const isRequired = [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) === -1 && this.optional !== true;

        if (value === undefined || value === null) {
            if (isRequired) {
                throw new ValidationError({
                    path: this._path,
                    message: "This field is required",
                });
            }
            return undefined;
        }

        if (typeof value !== "object" || Array.isArray(value)) {
            throw new ValidationError({
                path: this._path,
                message: "This field expects an object value.",
            });
        }

        const built = this._subSchema
            .setPath(this._path)
            .build(value as IValues, valueBeforeUpdate as IValues, validationOptions)
            .values;

        const composed = this.composeValue(built, validationOptions);

        // An empty object collapsed to "unset" — a required field may not do that.
        if (composed === undefined && isRequired) {
            throw new ValidationError({
                path: this._path,
                message: "This field is required",
            });
        }

        return composed;
    }
}
