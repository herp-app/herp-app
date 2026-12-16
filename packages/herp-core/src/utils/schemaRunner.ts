import type { FieldPath, IValues } from "herp-types";
import type { FormFieldStates } from "herp-types";
import type { ISchema } from "herp-types";
import type { GenerateFieldStateConfig } from "./generateFieldState.js";
import { generateFieldState } from "./generateFieldState.js";

/**
 * @file Creates the form state of every field of a schema.
 */

/**
 * Runs through every field of an ISchema to create the formState for each field.
 *
 * @param props
 */
 const schemaRunner = (props: {schema: ISchema, values: IValues, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath, excludeFields?: boolean, config?: GenerateFieldStateConfig}) => {
    const {schema, values, path, renderedFieldsStates, schemaPath, excludeFields, config} = props;

    for (const [fieldName, field] of Object.entries(schema)) {
        generateFieldState({
            field,
            fieldName,
            path,
            value: values[fieldName],
            schemaPath,
            renderedFieldsStates,
            excluded: excludeFields,
            config,
        })
    }
}

export {
    schemaRunner
}
