import type { FieldPath, FormFieldStates, IFormState, ISchema, IValues } from "herp-types";
import { schemaRunner as sharedSchemaRunner } from "herp-core";

/**
 * @file Web side of `schemaRunner` of herp-core: creates the form state of every field of a schema
 * with the form's configuration.
 */

/**
 * Runs through every field of an ISchema to create the formState for each field.
 *
 * @param {{schema: ISchema, values: IValues, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath}} props
 */
 const schemaRunner = (props: {schema: ISchema, values: IValues, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath, excludeFields?: boolean, formConfiguration: IFormState["formConfiguration"]}) => {
    const {formConfiguration, ...rest} = props;
    sharedSchemaRunner({
        ...rest,
        config: { showErrors: formConfiguration.showErrors },
    });
}

export {
    schemaRunner
}
