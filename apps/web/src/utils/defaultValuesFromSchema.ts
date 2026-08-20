import type { IField, IFieldMultiple, ISchema, IValues } from "herp-types";
import { isOfType } from "./helper";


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

                        if (itemValue) {
                            multiOutput.push(itemValue);
                        }
                    }
                    return multiOutput;
                }
                break;

            case "number":
                if (field.defaultValue) {
                    if (typeof field.defaultValue === "string") {
                        return undefined;
                    }
                    return field.defaultValue;
                }
                break;

            default:
                if (field.defaultValue) {
                    return field.defaultValue;
                }
        }
    }

    for (const [fieldName, field] of Object.entries(schema)) {
        const value = fieldDefaultValue(field);
        if (!value) continue;
        output[fieldName] = value;
    }

    return output;
}