import type { IField, IFieldMultiple, ISchema, IValues } from "herp-types";
import { isOfType } from "./helper";

/**
 * @file The values a form opened in create mode starts from: every field's default, nested
 * documents and blocks filled from their sub-fields, a list from its default or its minimum of
 * default items. Every default except undefined, null and an empty text counts — the falsy ones
 * false and 0 included, while '' is never a default, whatever the field type (a string included)
 * — the same rule the shared generateFieldState seeds a form with.
 */

/** A default that is set at all: anything but undefined, null or an empty text; false and 0 count. */
const hasDefault = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

export default function defaultValuesFromSchema(schema: ISchema): IValues {
    let output: IValues = {_hid: ""};

    function fieldDefaultValue(field: IField) {
        switch (field.fieldType) {
            case "document":
            case "block":
                const docOutput = defaultValuesFromSchema(field.fields as ISchema);
                if (Object.keys(docOutput).length > 1) {
                    return docOutput
                }
                break;

            case "multiple":
                // A configured list default wins over generated min-items — it may
                // carry expressions (e.g. `["{{context(currentTenant:/currentTenant)}}"]`),
                // which the form resolves against the data context before use.
                if (Array.isArray(field.defaultValue) && field.defaultValue.length > 0) {
                    return field.defaultValue;
                }
                if (isOfType<IFieldMultiple>(field, "items") && field?.options?.min && field.options?.min > 0) {
                    let multiOutput: Array<unknown> = [];
                    for (let i = 0; i < field.options.min; i++) {
                        const itemValue = fieldDefaultValue(field.items);

                        if (hasDefault(itemValue)) {
                            multiOutput.push(itemValue);
                        }
                    }
                    return multiOutput;
                }
                break;

            case "number":
                if (hasDefault(field.defaultValue)) {
                    if (typeof field.defaultValue === "string") {
                        return undefined;
                    }
                    return field.defaultValue;
                }
                break;

            default:
                if (hasDefault(field.defaultValue)) {
                    return field.defaultValue;
                }
        }
    }

    for (const [fieldName, field] of Object.entries(schema)) {
        const value = fieldDefaultValue(field);
        if (!hasDefault(value)) continue;
        output[fieldName] = value;
    }

    return output;
}