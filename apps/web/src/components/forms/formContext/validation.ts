import type { FormFieldStates, IFormFieldState, IFormState, ISchema, IValues } from 'herp-types';
import { ValidationError } from 'yup';
import { hasExpressions } from 'herp-expressions';
import { schemaRunner } from './schemaRunner';
import { getFieldValidation } from '../SchemaValidator';
import { getFieldSettingsBySchemaPath } from './getFieldSettings';

/** Escapes a string for use inside a RegExp pattern. */
export const regExpEscape = (expression: string) => expression.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');

/**
 * Validate a field value against its schema. Mutates the provided field state
 * (error, value) in place -- typically called inside an immer draft.
 *
 * If a nested validation error occurs at a different path (e.g. block field
 * validation flagging a child), the error is written to that child via `allFields`.
 */
export function validateField(
    fieldState: IFormFieldState,
    value: unknown,
    formConfiguration: IFormState["formConfiguration"],
    allFields: Record<string, IFormFieldState>,
    schema: ISchema,
): boolean {
    const field = getFieldSettingsBySchemaPath(schema, fieldState.schemaPath);
    if (!field) return true;

    // Data-input expressions ({{date(now-7d)}}, {{context(...)}}, …) resolve at
    // runtime and can't be validated against the field's target type. Accept
    // them as-is — otherwise a typed field (date / number / reference …) flags
    // the expression as an error and FormAction drops the value, so e.g. a
    // filter condition with a dynamic value never persists.
    if (typeof value === "string" && hasExpressions(value)) {
        fieldState.value = value;
        fieldState.error = null;
        return true;
    }

    const validate = field.fieldType === "block"
        ? getFieldValidation({ ...field, fieldType: "string" }, { mode: formConfiguration.mode })
        : getFieldValidation(field, { mode: formConfiguration.mode });

    try {
        const casted = validate.validateSync(value);
        fieldState.value = casted;
        fieldState.error = null;
        return true;
    } catch (e: unknown) {
        if (e instanceof ValidationError) {
            if (e.path && allFields[e.path]) {
                allFields[e.path].error = e.message;
            } else {
                fieldState.error = e.message;
            }
        } else {
            console.warn("Unintended error in value validation", e);
        }
        return false;
    }
}

/** Build the initial Record<path, IFormFieldState> for the form's schema + values.
 *  Optionally validates all fields if formConfiguration.validateOnLoad is true. */
export function stateValueBuilder(
    schema: ISchema,
    values: IValues,
    formConfiguration: IFormState["formConfiguration"],
): FormFieldStates {
    const renderedFieldsStates: FormFieldStates = {};
    schemaRunner({ schema, values, path: [], renderedFieldsStates, formConfiguration });

    if (formConfiguration.validateOnLoad) {
        for (const key of Object.keys(renderedFieldsStates)) {
            renderedFieldsStates[key].errorShow = true;
            validateField(
                renderedFieldsStates[key],
                renderedFieldsStates[key].value,
                formConfiguration,
                renderedFieldsStates,
                schema,
            );
        }
    }
    return renderedFieldsStates;
}
