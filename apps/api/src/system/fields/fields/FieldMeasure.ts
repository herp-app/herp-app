import type { IValues } from "../BaseCollection.js";
import type { ISchema as ISchemaInternal, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldMeasure as IFieldMeasureBase, IMeasureValue, Hid } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { MEASURE_DIMENSIONS, fieldTypeOf } from "herp-types";
import Joi from "joi";
import FieldComposite from "../FieldComposite.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import Field from "../Field.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { getListServiceInstance } from "../../lists/listServiceAccessor.js";

/** @file The measure field type: an amount with its unit, plus a derived base amount for filters and sorts. */

export interface IFieldMeasure extends OverrideKeys<IFieldMeasureBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Per-unit knowledge the field needs at validation time. */
interface IUnitMeta {
    factor?: number;
    minorUnits?: number;
}

/**
 * Amount + unit as ONE value: `{ amount, unit, baseAmount }`. The unit is a
 * key of the `units` list (or `currencies` for `dimension: currency`),
 * restricted to the field's dimension. `baseAmount` is DERIVED on every write
 * (amount × the unit's factor to the dimension's base unit; amount when the
 * unit has no factor) — filters, sorts and aggregations target it so values
 * in different units compare correctly. No dimensional algebra, no currency
 * conversion.
 */
export default class FieldMeasure extends FieldComposite {

    static fieldType: IFieldMeasure["fieldType"] = "measure";
    static fieldInformation = { label: "Measure", description: "An amount with its unit (e.g. 12.5 m², 4.90 EUR)" };

    declare public readonly defaultValue: IFieldMeasure["defaultValue"];
    declare public readonly options: IFieldMeasure["options"];

    private readonly _unitMeta = new Map<string, IUnitMeta>();

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__measure").toString()),
        fieldType: Joi.string().valid("measure").required().label("Field Type"),
        defaultValue: Joi.object().keys({
            amount: Joi.number().required(),
            unit: Joi.string().required(),
        }).optional().label("Default Value"),
        options: Field.schemaOptions.keys({
            dimension: Joi.string().valid(...MEASURE_DIMENSIONS).required().label("Dimension"),
            units: Joi.array().items(Joi.string()).optional().label("Units")
                .description("Restriction to a subset of the dimension's units"),
            precision: Joi.number().integer().min(0).optional().label("Precision")
                .description("Decimal places the amount is rounded to; currency defaults to the currency's minor units"),
            normalizeTo: Joi.string().optional().label("Normalize To")
                .description("Storage unit: accepted values are converted to this unit on write"),
        }).required(),
    }).id("FieldMeasure");

    static schema = new SchemaStarter(fieldTypeOf(FieldMeasure.fieldType), FieldMeasure.schemaRaw);

    constructor(field: IFieldMeasure) {
        super(field, FieldMeasure.schema);

        const dimension = this.options.dimension;
        const listName = dimension === "currency" ? "currencies" : "units";

        // Per-unit factors/minorUnits for composeValue — resolved once at
        // construction, like the unit enumeration's items.
        const items = getListServiceInstance().getItems(
            listName,
            dimension === "currency" ? undefined : { dimension },
        ) as Array<{ key: string; factor?: unknown; minorUnits?: unknown }>;
        for (const item of items) {
            this._unitMeta.set(item.key, {
                factor: typeof item.factor === "number" ? item.factor : undefined,
                minorUnits: typeof item.minorUnits === "number" ? item.minorUnits : undefined,
            });
        }

        this._loadSubSchema({
            // Components stay optional here: the PAIR rule (no amount without
            // unit) and required-ness live in composeValue / the composite
            // base, which produce the coherent error messages.
            amount: {
                type: "field", fieldType: "number", bundle: SYSTEM_BUNDLE,
                name: "amount", label: "Amount", optional: true,
                options: this.options.suffix ? { suffix: this.options.suffix } : undefined,
            },
            unit: {
                type: "field", fieldType: "enumeration", bundle: SYSTEM_BUNDLE,
                name: "unit", label: "Unit", optional: true,
                options: {
                    itemsSource: listName,
                    ...(dimension === "currency" ? {} : { itemsFilter: { dimension } }),
                    ...(this.options.units?.length ? { itemsSubset: this.options.units } : {}),
                },
            },
            baseAmount: {
                type: "field", fieldType: "number", bundle: SYSTEM_BUNDLE,
                name: "baseAmount", label: "Base Amount", optional: true,
                description: "Derived: amount converted to the dimension's base unit",
            },
        } as unknown as ISchemaInternal);

        // normalizeTo must be a convertible unit of this field — a broken
        // storage unit is a configuration error, caught at load time.
        const normalizeTo = this.options.normalizeTo;
        if (normalizeTo !== undefined) {
            const normalizeMeta = this._unitMeta.get(normalizeTo);
            if (!normalizeMeta || normalizeMeta.factor === undefined) {
                throw new Error(`normalizeTo "${normalizeTo}" is not a convertible unit of dimension "${dimension}".`);
            }
            if (this.options.units?.length && !this.options.units.includes(normalizeTo)) {
                throw new Error(`normalizeTo "${normalizeTo}" must be part of the field's units.`);
            }
        }

    }

    protected composeValue(values: IValues, _validationOptions: IValidationOptions): IValues {
        let amount = values.amount as number | undefined | null;
        let unit = values.unit as string | undefined | null;

        // Both halves empty → the whole value is unset.
        if ((amount === undefined || amount === null) && !unit) {
            return undefined as unknown as IValues;
        }

        // One half without the other is exactly what this type exists to prevent.
        if (amount === undefined || amount === null || !unit) {
            throw new ValidationError({
                path: this._path,
                message: "A measure needs both an amount and a unit.",
            });
        }

        let meta = this._unitMeta.get(unit) ?? {};

        // Storage-unit normalization: convert BEFORE rounding, so precision
        // applies to what is actually stored (5 in → 127 mm, then round).
        const normalizeTo = this.options.normalizeTo;
        if (normalizeTo !== undefined && unit !== normalizeTo) {
            const normalizeMeta = this._unitMeta.get(normalizeTo);
            if (meta.factor === undefined || normalizeMeta?.factor === undefined) {
                throw new ValidationError({
                    path: this._path,
                    message: `"${unit}" cannot be converted to the storage unit "${normalizeTo}".`,
                });
            }
            // toPrecision kills binary-float noise from the division.
            amount = parseFloat(((amount * meta.factor) / normalizeMeta.factor).toPrecision(12));
            unit = normalizeTo;
            meta = normalizeMeta;
        }

        const precision = this.options.precision
            ?? (this.options.dimension === "currency" ? meta.minorUnits ?? 2 : undefined);
        if (precision !== undefined) {
            const factor = Math.pow(10, precision);
            amount = Math.round(amount * factor) / factor;
        }

        // Always recomputed — an incoming baseAmount is never trusted.
        const baseAmount = meta.factor !== undefined ? amount * meta.factor : amount;

        return { amount, unit, baseAmount };
    }

    public getDefinition(): IFieldMeasure {
        return {
            ...super.getDefinition(),
            fieldType: FieldMeasure.fieldType,
            defaultValue: this.defaultValue,
            options: this.options,
            // Expose the fixed components so every schema walker (filter
            // paths, web rendering, populate) sees them like document fields.
            fields: this.getSubSchema().getDefinition(),
        } as IFieldMeasure;
    }
}
