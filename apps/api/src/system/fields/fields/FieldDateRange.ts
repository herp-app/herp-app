import type { IValues } from "../BaseCollection.js";
import type { IField } from "../Field.js";
import type { FieldPath, IFieldPreparation, IFieldWithPreparation, ISchema as ISchemaInternal, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldDateRange as IFieldDateRangeBase, Hid } from "herp-types";
import type { DateRangeProblem, DateRangeProblemCode, DateRangeValue } from "herp-times";
import type { MakeHidOptional, OverrideKeys } from "../../utils/TypescriptHelpers.js";
import type { IPreparedTimeZone } from "../../tenants/recordTimeZone.js";
import { fieldTypeOf } from "herp-types";
import { canonicalTimeZone, deriveDateRange, validateDateRange } from "herp-times";
import Joi from "joi";
import FieldComposite from "../FieldComposite.js";
import Field from "../Field.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { preparedOwnValue, preparedTimeZone, recordTimeZone } from "../../tenants/recordTimeZone.js";

/**
 * @file The dateRange field type: a time span as local times plus a time zone, or as whole days,
 * close to iCal. The local times are the truth. The field derives the moments start, end and
 * seriesEnd on every write (create and update) and never trusts the moments a client sends. Read
 * builds give the stored value back as it is. An update replaces the whole value. A timed value
 * without a zone gets the zone of the record's tenant (else the default tenant's, else UTC), which
 * the preparation pass looks up. An all-day value has no zone, a zone it gets is dropped. The index
 * of the field goes to the parts start and seriesEnd (the window query).
 */

export interface IFieldDateRange extends OverrideKeys<MakeHidOptional<IFieldDateRangeBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/** The definition of a dateRange with its parts, as getDefinition gives it. */
export interface IFieldDateRangeDefinition extends IFieldDateRange {
    fields: Record<string, IField>;
}

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** The parts the server derives. A client's values for them are dropped. */
const DERIVED_PARTS = ["start", "end", "seriesEnd"] as const;

/** The builds that read a stored value. They never derive again. */
const READ_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead];

/** A dateRange value that breaks its rules. codes lists every problem, the text is the one of the first. */
export class DateRangeValidationError extends ValidationError {
    public readonly problems: ReadonlyArray<DateRangeProblem>;

    constructor(path: FieldPath, problems: ReadonlyArray<DateRangeProblem>) {
        super({ path, message: problems[0]?.message ?? "The date range is not valid" });
        this.problems = problems;
    }

    public get codes(): DateRangeProblemCode[] {
        return this.problems.map((problem) => problem.code);
    }
}

/** A plain object value, not a list or a Date. */
function isValueObject(value: unknown): value is IValues {
    return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

/** A text that is not empty. */
function isText(value: unknown): value is string {
    return typeof value === "string" && value !== "";
}

export default class FieldDateRange extends FieldComposite implements IFieldWithPreparation {

    static fieldType: IFieldDateRange["fieldType"] = "dateRange";
    static fieldInformation = { label: "Date range", description: "A start and an end in local time with a time zone, or whole days" };

    declare public readonly options: IFieldDateRange["options"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__dateRange").toString()),
        fieldType: Joi.string().valid("dateRange").required().label("Field Type"),
        // A fixed default date is of no use, and the storage ignores unique on an object
        defaultValue: Joi.forbidden(),
        unique: Joi.forbidden(),
    }).id("FieldDateRange");

    static schema = new SchemaStarter(fieldTypeOf(FieldDateRange.fieldType), FieldDateRange.schemaRaw);

    constructor(field: IFieldDateRange) {
        super(field, FieldDateRange.schema);

        // Every part is optional: the rules of the whole value live in composeValue. The index of
        // the field goes to start and seriesEnd, the parts the window query reads.
        const index = this.index === true ? { index: true } : {};
        const part = (name: string, fieldType: string, label: string, extra: object = {}) => ({
            type: "field", fieldType, bundle: SYSTEM_BUNDLE, name, label, optional: true, ...extra,
        });
        this._loadSubSchema({
            startLocal: part("startLocal", "string", "Start (local time)"),
            endLocal: part("endLocal", "string", "End (local time)"),
            timeZone: part("timeZone", "string", "Time zone"),
            allDay: part("allDay", "boolean", "All day"),
            start: part("start", "date", "Start", index),
            end: part("end", "date", "End"),
            seriesEnd: part("seriesEnd", "date", "Series end", index),
        } as unknown as ISchemaInternal);
    }

    /**
     * Looks up the zone of the record's tenant for a timed value without a zone. validate cannot
     * wait for the database, so the pass does it before. Inside a list the key of the value is the
     * index of the entry, which the path of the call names.
     */
    public async prepare(preparation: IFieldPreparation): Promise<IPreparedTimeZone | undefined> {
        const value = preparedOwnValue(preparation, this._path, this.name);
        if (!isValueObject(value) || value.allDay === true || isText(value.timeZone)) {
            return undefined;
        }
        return { timeZone: await recordTimeZone(preparation.rootValues, preparation.rootValuesBefore) };
    }

    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        const writing = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        if (!writing || !isValueObject(value)) {
            return super.validate(validationOptions, value, valueBeforeUpdate);
        }

        // The derived parts are dropped before the parts are checked. A date part would read a
        // text without offset in the zone of the process, and a wrong one would refuse the write.
        const local: IValues = { ...value };
        for (const name of DERIVED_PARTS) {
            delete local[name];
        }

        // An update replaces the whole value, so a stored zone or allDay never stays behind. A
        // protected or forbidden field still keeps its stored value.
        const keepsStored = validationMode === ValidationMode.update && (this._protected || this._forbidden);
        return super.validate(validationOptions, local, keepsStored ? valueBeforeUpdate : undefined);
    }

    protected composeValue(values: IValues, validationOptions: IValidationOptions): IValues {
        if (READ_MODES.includes(validationOptions.validationMode)) {
            return Object.keys(values ?? {}).length > 0 ? values : undefined as unknown as IValues;
        }

        // Without start and end the value is not set, also when a zone was sent with it
        if (!isText(values.startLocal) && !isText(values.endLocal)) {
            return undefined as unknown as IValues;
        }

        const allDay = values.allDay === true;
        const fallbackZone = allDay ? undefined : preparedTimeZone(validationOptions.prepared, this._path);
        const range: DateRangeValue = {
            startLocal: values.startLocal as string | undefined,
            endLocal: values.endLocal as string | undefined,
            allDay: values.allDay as boolean | undefined,
            // herp-times does not check the zone of an all-day value
            timeZone: isText(values.timeZone) ? values.timeZone : undefined,
        };

        const problems = validateDateRange(range, fallbackZone);
        if (problems.length > 0) {
            throw new DateRangeValidationError(this._path, problems);
        }
        const { start, end, seriesEnd } = deriveDateRange(range, fallbackZone);

        const output: IValues = { startLocal: range.startLocal, endLocal: range.endLocal };
        // An all-day value floats, its zone is dropped
        if (allDay) {
            output.allDay = true;
        } else {
            output.timeZone = canonicalTimeZone((range.timeZone ?? fallbackZone) as string);
        }
        return { ...output, start, end, seriesEnd };
    }

    public getDefinition(): IFieldDateRangeDefinition {
        return {
            ...super.getDefinition(),
            fieldType: FieldDateRange.fieldType,
            options: this.options,
            // The parts, so every schema walker (filter paths, search, web) sees them
            fields: this.getSubSchema().getDefinition(),
        } as IFieldDateRangeDefinition;
    }
}
