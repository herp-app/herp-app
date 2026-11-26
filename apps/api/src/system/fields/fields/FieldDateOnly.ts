import type { IFieldPreparation, IFieldWithPreparation, IValidationOptions } from '../../schemas/ISchema.js';
import type { IPreparedTimeZone } from '../../tenants/recordTimeZone.js';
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
import { FALLBACK_TIME_ZONE, toLocal } from 'herp-times';
import { preparedOwnValue, preparedTimeZone, recordTimeZone } from '../../tenants/recordTimeZone.js';

/**
 * @file The dateOnly field type. Its value is a calendar day without a time, stored as `"YYYY-MM-DD"`.
 * A moment it gets (a Date, or ISO text with Z or an offset) is cut to its day in the zone of the
 * record's tenant, which the preparation pass looks up. A build without that pass (a filter, a read)
 * cuts in UTC, never in the zone of the process. ISO text without an offset is a local time already,
 * so its own day is kept.
 */

export interface IFieldDateOnly extends OverrideKeys<MakeHidOptional<IFieldDateOnlyBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** A calendar date followed by a time part — `2026-09-08T13:19:58.896Z`, with or without zone. */
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** ISO text of a local time without an offset, with a real time of day and nothing after it. */
const LOCAL_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
/** The end of ISO text that makes it a moment: Z or an offset. */
const ISO_ZONE_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** A moment that has to be cut to a day in a zone: a Date, or ISO text with Z or an offset. */
function isMoment(value: unknown): value is Date | string {
    if (value instanceof Date) { return true; }
    return typeof value === "string" && ISO_DATE_TIME_PATTERN.test(value) && ISO_ZONE_SUFFIX.test(value);
}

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
export default class FieldDateOnly extends Field implements IFieldWithPreparation {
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

    /** Looks up the zone of the record's tenant when the value is a moment that validate cuts to a day. */
    public async prepare(preparation: IFieldPreparation): Promise<IPreparedTimeZone | undefined> {
        if (!isMoment(preparedOwnValue(preparation, this._path, this.name))) {
            return undefined;
        }
        return { timeZone: await recordTimeZone(preparation.rootValues, preparation.rootValuesBefore) };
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

        // A moment is cut to its day in the zone of the record's tenant. herp-expressions like
        // `{{date(now-5y)}}` resolve to a moment, and a filter or a workflow writing one into a
        // calendar-date field means that day. Without a prepared zone it is UTC.
        if (isMoment(value)) {
            const timeZone = preparedTimeZone(validationOptions.prepared, this._path) ?? FALLBACK_TIME_ZONE;
            try {
                value = toLocal(value, timeZone).slice(0, 10);
            } catch {
                // an invalid moment is refused below with the value as it came
            }
        } else if (typeof value === "string" && LOCAL_DATE_TIME_PATTERN.test(value)) {
            // A local time without an offset: its day is the day. Other text is refused below
            value = value.slice(0, 10);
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
