import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldDateOnly as IFieldDateOnlyBase, Hid } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The dateOnly field type. Its value is a calendar day without a time, stored as `"YYYY-MM-DD"`.
 */

export interface IFieldDateOnly extends OverrideKeys<MakeHidOptional<IFieldDateOnlyBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** A calendar date followed by a time part — `2026-09-08T13:19:58.896Z`, with or without zone. */
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** True for a pattern-matching string that is a REAL calendar date. */
export function isDateOnly(value: string): boolean {
    if (!DATE_ONLY_PATTERN.test(value)) { return false; }
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * A calendar date without time or timezone, stored as `"YYYY-MM-DD"` — a
 * delivery date means the same DAY everywhere, unlike an instant-typed `date`
 * that shifts across timezones. Lexicographically sortable and comparable.
 */
export default class FieldDateOnly extends Field {
    static fieldType: IFieldDateOnly["fieldType"] = 'dateOnly';
    static fieldInformation = { label: "Date (day only)", description: "A calendar date without time — never shifts across timezones" };

    public readonly storageType = StorageTypes.String;
    declare public readonly defaultValue: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__dateOnly").toString()),
            fieldType: Joi.string().valid('dateOnly').required().label("Field Type"),
            defaultValue: Joi.string().pattern(DATE_ONLY_PATTERN).optional().label("Default Value"),
        })
        .id('FieldDateOnly');

    static schema = new SchemaStarter(fieldTypeOf(FieldDateOnly.fieldType), FieldDateOnly.schemaRaw);

    constructor(field: IFieldDateOnly) {
        super(field, FieldDateOnly.schema);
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

        // no value is given
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined
            && value === undefined
            && valueBeforeUpdate === undefined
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

        const isRequired = [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) === -1 && this.optional !== true;

        if (value === undefined || value === null || value === "") {
            if (isRequired) {
                throw new ValidationError({ path: this._path, message: "This field is required" });
            }
            return undefined;
        }

        // A Date instance is accepted and collapsed to ITS LOCAL calendar day
        // (a picker's midnight-local Date means that day, not the UTC one).
        // The same goes for an ISO date-time string: herp-expressions like
        // `{{date(now-5y)}}` resolve to an instant, and a filter or a workflow
        // writing one into a calendar-date field means that day.
        if (typeof value === "string" && ISO_DATE_TIME_PATTERN.test(value)) {
            const parsed = new Date(value);
            if (!isNaN(parsed.getTime())) { value = parsed; }
        }
        if (value instanceof Date && !isNaN(value.getTime())) {
            const pad = (n: number) => String(n).padStart(2, "0");
            value = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
        }

        if (typeof value !== "string" || !isDateOnly(value)) {
            throw new ValidationError({
                path: this._path,
                message: `"${String(value)}" is not a valid date (expected YYYY-MM-DD).`,
            });
        }

        return value;
    }

    public getDefinition(): IFieldDateOnly {
        return {
            ...super.getDefinition(),
            fieldType: FieldDateOnly.fieldType,
            defaultValue: this.defaultValue,
        };
    }
}
