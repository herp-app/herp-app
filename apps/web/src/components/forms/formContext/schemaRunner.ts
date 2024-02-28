import { IValues } from "../../../app/IApp";
import { ISchema } from "../../fields/ISchema";
import { FieldPath } from "../../menus/IMenu";
import { FormFieldStates, IFormState } from "../IForm";
import { generateFieldState } from "./generateFieldState";

/**
 * Runs through every field of an ISchema to create the formState for each field.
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