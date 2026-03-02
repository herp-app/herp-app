import type { FieldPath, FormFieldStates, IField, IFormState } from "herp-types";
import { generateFieldState as sharedGenerateFieldState } from "herp-types/utils";

type Props = {
    field: IField;
    value?: unknown;
    path: FieldPath;
    renderedFieldsStates: FormFieldStates;
    schemaPath?: FieldPath;
    fieldName?: string;
    excluded?: boolean;
    formConfiguration: IFormState["formConfiguration"];
};

/**
* Generates a state object for one field for the formState
*
* @param {{field: IField, value?: unknown, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath, fieldName?: string}} props
*/
const generateFieldState = (props: Props) => {
    const {formConfiguration, ...rest} = props;
    sharedGenerateFieldState({
        ...rest,
        config: { showErrors: formConfiguration.showErrors },
    });
}

export {
    generateFieldState
};
