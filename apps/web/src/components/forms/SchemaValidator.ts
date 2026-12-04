import type { IField, IFormState, ISchema } from "herp-types";
import * as Yup from "yup";
import { ObjectSchema } from "yup";
import { getHid } from "../../utils/helper";
import { FormValidationModes } from "herp-types";
import { isColorValue, toColorValue } from "herp-types/utils";
import { validateDateRange } from "herp-times";

/**
 * @file The yup validation a Form runs before a save, built from the herp schema per field type
 * and mode. A bound or option set to null counts as not set. A dateRange uses validateDateRange
 * of herp-times, so the form and the server know the same rules.
 */

/** True when a dateRange value has neither a start nor an end, so it counts as not set. */
function isDateRangeUnset(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value !== "object" || Array.isArray(value)) return false;
    const { startLocal, endLocal } = value as { startLocal?: unknown; endLocal?: unknown };
    const missing = (text: unknown) => text === undefined || text === null || text === "";
    return missing(startLocal) && missing(endLocal);
}

type FieldValidationOptions = {
    forceOptional?: boolean; 
    mode?: IFormState["formConfiguration"]["mode"];
}

/**
 * Generates a Yup validation instance based on the given field settings
 *
 * @export
 * @param {IField} field
 * @return {*}  {Yup.AnySchema}
 */
export function getFieldValidation(field: IField, options?: FieldValidationOptions): Yup.Schema {
    let schema: Yup.Schema = Yup.string();

    if (field.fieldType === "document") {
        schema = getSchemaValidation(field.fields as ISchema);
    }

        
    if (field.fieldType === "block") {
        const tmpSchema = getSchemaValidation(field.fields as ISchema, { forceOptional: true });
        let shape: Yup.AnyObject = {};
        for (const [fieldName] of Object.entries(tmpSchema.fields)) {
            shape[fieldName] = Yup.lazy((value) => {
                if (value === undefined) return Yup.mixed().notRequired();
                return tmpSchema.fields[fieldName] as Yup.Schema;
            });
        }
        schema = Yup.object(shape) as Yup.AnyObjectSchema;
        if (schema instanceof ObjectSchema) {
            schema = schema.transform(function(value) {
                if (value === null) {
                    return undefined;
                }
                // If false is passed, skip the transform
                if (Object.keys(value).filter(item => !item.startsWith("_")).length === 1) {
                    return value;
                }
                return undefined;
                }).test(
                'is-block',
                'You have to select and fill a block',
                (value) => {
                    if (value === null) {
                        return true;
                    }    
                    return Object.keys(value).filter(item => !item.startsWith("_")).length === 1
                },
                );
        }
    }
    
    if (field.fieldType === "multiple") {
        const arraySchema = Yup.array().of(
            getFieldValidation(field.items as IField)
        )
        .min(field?.options?.min ? Number(field.options.min) : field.optional ? 0 : 1, "This field must have at least {{d($min = 1  >> 1 item; >> $min items)}}")
        .max(field?.options?.max ? Number(field.options.max) : 9999999999, "This field can not have more than $max items");

        schema = arraySchema;
    }

    if (field.fieldType === "keyValue") {
        schema = Yup.object();
    }

    if (field.fieldType === "boolean") {
        schema = Yup.boolean();
    }

    if (field.fieldType === "serial") {
        if (options?.mode && options.mode === "search") {
            return Yup.string();
        }
        
        return Yup.string().optional();
    }

    // A secret sends an operation object; a stored one comes back as its status, which keeps it.
    if (field.fieldType === "secret") {
        if (options?.mode && options.mode === FormValidationModes.edit) {
            return Yup.mixed().optional();
        }
        schema = Yup.mixed();
    }

    if (field.fieldType === "password") {
        if (options?.mode && options.mode === FormValidationModes.edit) {
            return Yup.string().optional();
        }
        schema = Yup.string();
    }

    if (field.fieldType === "number") {
        let number = Yup.number().typeError('This value should be a number!');
        if (field?.options?.min != null) {
            number = number.min(Number(field.options.min), "The value must be greater than or equal to $min");
        }
        if (field?.options?.max != null) {
            number = number.max(Number(field.options.max), "The value must be lower than or equal to $max");
        }
        schema = number;
    }

    if (field.fieldType === "date") {
        // An empty string is "not set", not an invalid date — optional date
        // fields must pass, required ones fail via required() instead of a
        // misleading cast error.
        schema = Yup.date()
            .transform((value, original) => (original === "" || original === null ? undefined : value))
            .typeError('This value should be a valid date!');
    }

    if (field.fieldType === "reference") {
        schema = Yup.string().transform((value) => {
            return getHid(value);
        });
    }

    if (field.fieldType === "string") {
        schema = Yup.string();
        if(field.defaultInputWidget?.configuration?.maxLength) {
            schema = Yup.string().max(Number(field.defaultInputWidget.configuration.maxLength), "This field can not have more than $max characters");
        }
        const format = (field.options as { format?: string } | undefined)?.format;
        if (format === "email") {
            schema = (schema as Yup.StringSchema).email("This value should be a valid e-mail address!");
        }
        if (format === "url") {
            schema = (schema as Yup.StringSchema).url("This value should be a valid URL!");
        }
        if (format === "color") {
            schema = (schema as Yup.StringSchema).test(
                "color",
                "This value should be #rrggbb, a herp colour like teal or grey, or info, success, warning or error!",
                // An older MUI color name is fine: the core stores it as its herp-ui colour.
                (value) => !value || isColorValue(toColorValue(value)),
            );
        }
    }

    // `unknown` fields carry arbitrary values (objects, arrays, primitives) —
    // e.g. the If/Switch mingo condition filters. The Yup.string() fallback
    // would reject every non-string value ("must be a string type").
    if (field.fieldType === "unknown") {
        schema = Yup.mixed();
    }

    // `filter` fields hold a serialized filter: classic config forms store the
    // chips widget's JSON STRING, the workflow node forms store the parsed
    // filter OBJECT (Fetch `filter` input / scheduled-query `conditions`).
    // The Yup.string() fallback would reject the object shape.
    if (field.fieldType === "filter") {
        schema = Yup.mixed();
    }

    // `schema` fields carry field-definition maps or the workflow user-form
    // blob ({ fields, form, layout, widgets }) — objects, never strings.
    if (field.fieldType === "schema") {
        schema = Yup.mixed();
    }


    // The dynamic-document pair carries objects too: a map of field definitions
    // (schema side) and a values object that is validated at runtime against the
    // linked schema, not statically here (values side).
    if (field.fieldType === "dynamicDocumentSchema" || field.fieldType === "dynamicDocumentValues") {
        schema = Yup.mixed();
    }

    // A vocabulary value is the term's stable key — a plain string.
    if (field.fieldType === "vocabulary") {
        schema = Yup.string();
    }

    // A dateOnly is a "YYYY-MM-DD" string; the widget always produces the
    // exact shape, the api validates the real calendar date.
    if (field.fieldType === "dateOnly") {
        schema = Yup.string().matches(/^\d{4}-\d{2}-\d{2}$/, 'This value should be a valid date!');
    }

    // A percentage is a plain number (the FRACTION, 0.19 = 19%).
    if (field.fieldType === "percentage") {
        let fraction = Yup.number().typeError('This value should be a number!');
        if (field?.options?.min != null) fraction = fraction.min(Number(field.options.min));
        if (field?.options?.max != null) fraction = fraction.max(Number(field.options.max));
        schema = fraction;
    }

    // A measure is a fixed { amount, unit } object; the pair rule and unit
    // validation are enforced by the api — here only the shape and the
    // number-ness of the amount.
    if (field.fieldType === "measure") {
        schema = Yup.object({
            amount: Yup.number().typeError('This value should be a number!').nullable(),
            unit: Yup.string().nullable(),
            baseAmount: Yup.number().nullable(),
        });
    }

    // A dateRange is checked with the rules of herp-times. A missing zone is fine, the
    // server fills in the tenant zone. A value without start and end counts as not set.
    if (field.fieldType === "dateRange") {
        schema = Yup.mixed()
            .transform((value) => (isDateRangeUnset(value) ? undefined : value))
            .test("dateRange", function (value) {
                if (value === undefined || value === null) return true;
                const problem = validateDateRange(value).find((item) => item.code !== "zoneMissing");
                return problem ? this.createError({ message: problem.message }) : true;
            });
    }


    if (!field.optional && options?.forceOptional !== true && field.fieldType !== "block" && !field.protected && !field.options?.disabled) {
        schema = schema.required("This field is required");
    } else {
        schema = schema.nullable();
    }

    return schema;
}


/**
 * Generates a Yup validation object based on a given schema
 *
 * @export
 * @param {ISchema} schema
 * @return {*}  {Yup.ObjectSchema}
 */
export function getSchemaValidation(schema: ISchema, options?: FieldValidationOptions): Yup.ObjectSchema<any> {
    const validation = Yup.object().typeError("");

    let shape: Yup.ObjectShape = {};
    for (const [fieldName, field] of Object.entries(schema)) {
        if (["updatedAt", "updatedBy", "createdAt", "createdBy", "deleted"].indexOf(field.name) >= 0) {
            continue;
        }
        shape[fieldName] = getFieldValidation(field, options);
    }

    return validation.shape(shape);
}