import type { FieldPath, FormFieldStates, IFormState, ISchema, IValues } from "herp-types";
import { generateFieldState } from "./generateFieldState";

/**
 * Runs through every field of an ISchema to create the formState for each field.
 * This is quite different but must be in sync with the same schemaRunner in file:///./../../../../../api/system//
 *
 * @param {{schema: ISchema, values: IValues, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath}} props
 */
 const schemaRunner = (props: {schema: ISchema, values: IValues, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath, excludeFields?: boolean, formConfiguration: IFormState["formConfiguration"]}) => {
    const {schema, values, path, renderedFieldsStates, schemaPath, excludeFields, formConfiguration} = props;

    for (const [fieldName, field] of Object.entries(schema)) {
        generateFieldState({
            field,
            fieldName,
            path,
            value: values[fieldName],
            schemaPath,
            renderedFieldsStates,
            excluded: excludeFields,
            formConfiguration,
        })
    }
}

export {
    schemaRunner
}