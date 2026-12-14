import type { FormStateActions } from "./formContext/FormContext";
import { Button } from "herp-ui";
import type { IField, IFieldBlock, IFieldDocument, ISchema, IValues } from "herp-types";
import { useCallback, useMemo } from "react";
import { useFormActions, useFormAllFields, useFormSchema, useFormConfiguration } from "./formContext/FormContext";
import * as _ from "lodash";
import { getSchemaValidation } from "./SchemaValidator";
import { withClearedFields } from "./clearedFields";
import { ValidationError } from "yup";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { isOfType } from "../../utils/helper";
import { isEqual } from "lodash";
import { useDataContextSet } from "../../app/dataContext/DataContext";
import T, { useT } from "../translation/Translation";
import { useSystemLogMessage } from "../systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../systemLogMessages/utils";

/**
 * @file The action part of a Form: collects the field values for onChange and for a save,
 * validates them against the schema and hands them to onSubmit. onChange and a save send the
 * fields the user emptied as null (clearedFields), so the api empties them instead of keeping the
 * stored value.
 */

export const emptyValue = (field: IField) => {
    if (!field) {
        return null;
    }

    if (isOfType<IFieldDocument | IFieldBlock>(field, "fields") && (field.fieldType === "block" || field.fieldType === "document")) {
        const subFields = field.fields as ISchema;
        let values: IValues = {_hid: ""};
        for (const [subFieldName, subField] of Object.entries(subFields)) {
            values[subFieldName] = emptyValue(subField);
        }
        return values;
    }

    return undefined;
}

export type FormActionSubmit = (values: IValues, dispatch: (action: FormStateActions) => void) => Promise<void>;
export type FormActionChange = (values: IValues) => void;
export type FormError = { fieldPath: string; error: string };

type Props = {
    onSubmit?: FormActionSubmit;
    onChange?: FormActionChange;
    onErrors?: (errors: FormError[]) => void;
    contextKey?: string;
    /** false hides the built-in Save button — for hosts that persist through
     *  onChange (an onChange alone does NOT imply that; opt out explicitly). */
    showSaveButton?: boolean;
}

export type FormActionRef = {
    saved: (callback?: (success: boolean) => void) => void;
    validate: () => void;
    validateSync: () => FormError[];
    /**
     * Whether someone TYPED into this form — a field carries an edit mark. Only real input
     * leaves one: a widget that writes silently (a default, a computed price) does not, so a
     * form that was merely opened reads as untouched.
     */
    hasUserEdits: () => boolean;
}

const FormAction = forwardRef((props: Props, ref: React.Ref<FormActionRef>) => {
    const { onSubmit, onChange, onErrors, contextKey, showSaveButton } = props;
    const renderedFields = useFormAllFields();
    const schema = useFormSchema();
    const formConfiguration = useFormConfiguration();
    const formActions = useFormActions();
    const { addMessage } = useSystemLogMessage();
    const t = useT();
    const lastChangedValues = useRef<IValues>();
    const formTouched = useRef(false);
    const [, setContext] = useDataContextSet(contextKey ?? "formValues");
    const savingForm = useRef(false);
    const lastErrorsRef = useRef<string>('');

    // Adapter: routes FormStateActions-style dispatch to granular formActions.
    // Keeps onSubmit's (values, dispatch) callback signature stable for existing
    // consumers (FormSection, EntityForm, etc.) without reintroducing a central reducer.
    const dispatch = useMemo(() => {
        return (action: FormStateActions) => {
            switch (action.type) {
                case 'SET_VALUE': formActions.setValue({ fieldPath: action.fieldPath, value: action.value, userId: action.userId, silent: action.silent }); break;
                case 'SET_BLOCK': formActions.setBlock({ fieldPath: action.fieldPath, selectedKey: action.selectedKey, userId: action.userId, silent: action.silent }); break;
                case 'SET_ERROR': formActions.setError(action.fieldPath, action.error); break;
                case 'REMOVE_ERROR': formActions.removeError(action.fieldPath); break;
                case 'REMOVE_ALL_ERRORS': formActions.removeAllErrors(); break;
                case 'SHOW_ERROR': formActions.showError(action.fieldPath); break;
                case 'CLEAR_COLLABORATION': formActions.clearCollaboration(); break;
                case 'SET_EDITORS': formActions.setEditors(action.fieldPath, action.users); break;
                case 'TOUCHED': formActions.touched(action.fieldPath); break;
                case 'VALIDATE_ALL': formActions.validateAll(); break;
                case 'SET_FOCUS': formActions.setFocus(action.fieldPath, action.userId); break;
                case 'ADD_VALUE_TO_MULTIPLE': formActions.addValueToMultiple({ fieldPath: action.fieldPath, schemaPath: action.schemaPath, value: action.value, userId: action.userId }); break;
                case 'REMOVE_VALUE_FROM_MULTIPLE': formActions.removeValueFromMultiple({ fieldPath: action.fieldPath, schemaPath: action.schemaPath, userId: action.userId }); break;
                case 'SET_PRESENCE': formActions.setPresence(action.users); break;
                case 'SET_COLLABORATORS': formActions.setCollaborators(action.users); break;
                case 'SET_RENDERED_FIELDS': formActions.setRenderedFields(action.renderedFields, action.collaborators); break;
            }
        };
    }, [formActions]);

    useEffect(() => {
        if (savingForm.current) return;

        let toSave: IValues = { _hid: "" };

        for (const [fieldPath, field] of Object.entries(renderedFields)) {
            // when a field is changed then the form is touched
            if (field.changed) {
                formTouched.current = true;
            }

            // skip undefined, excluded and fields with errors (unless the
            // form opted in to emitting invalid values — replace-semantics
            // consumers would otherwise lose the stored value while a field
            // is transiently invalid)
            if (field.value === null || field.value === undefined || (field.error && !formConfiguration?.emitInvalidValues) || field.excluded) {
                continue;
            }

            // Only objects and arrays need a copy; a primitive per keystroke does not.
            _.set(toSave, _.toPath(fieldPath), typeof field.value === "object" ? _.cloneDeep(field.value) : field.value);
        }

        // Emptied fields travel as null here too, so a designer that saves from onChange can clear a key.
        toSave = withClearedFields(toSave, renderedFields, schema);

        // initial set changed value to decide later to trigger a change callback
        if (!formTouched.current && !lastChangedValues.current) {
            lastChangedValues.current = {...toSave};
        }

        const dataChanged = !isEqual(toSave, lastChangedValues.current);

        // set changed data as initial as long as the form is not touched by the user
        if (dataChanged && !formTouched.current) {
            lastChangedValues.current = {...toSave};
        }

        // Trigger a onChange
        if (toSave && formTouched.current && dataChanged) {
            lastChangedValues.current = {...toSave};
            if (onChange) onChange(toSave);

            // Store changed data in form context only when contextKey is explicitly set
            if (contextKey) setContext(toSave);
        }
    }, [renderedFields, schema, onChange, setContext, contextKey]);

    // Report field errors to parent
    useEffect(() => {
        if (!onErrors) return;

        const errors: FormError[] = Object.entries(renderedFields)
            .filter(([, f]) => f.error && !f.excluded)
            .map(([path, f]) => ({ fieldPath: path, error: f.error as string }));

        const key = errors.map(e => `${e.fieldPath}:${e.error}`).join('|');
        if (key !== lastErrorsRef.current) {
            lastErrorsRef.current = key;
            onErrors(errors);
        }
    }, [renderedFields, onErrors]);

    const validate = useCallback(() => {
        formActions.validateAll();
    }, [formActions]);

    const saved = (callback?: (success: boolean) => void) => {
        savingForm.current = true;
        // Validate all fields separately
        formActions.validateAll();

        let toSave: IValues = { _hid: "" };

        // build the data object from the rendered fields value
        for (const [fieldPath, field] of Object.entries(renderedFields)) {
            if (field.value === null || field.value === undefined || field.excluded) {
                continue;
            }
            _.set(toSave, _.toPath(fieldPath), _.cloneDeep(field.value));
        }

        // Validate the data with the schema. abortEarly:false so every
        // unsatisfied field is marked, not only the first.
        const validation = getSchemaValidation(schema, {mode: formConfiguration?.mode});
        validation.validate(toSave, { abortEarly: false }).then(valid => {
            if (!onSubmit) return;
            // Emptied fields go out as null after the validation (whose cast would drop some of
            // them): the api keeps a field that is not in the payload.
            onSubmit(withClearedFields(valid as IValues, renderedFields, schema), dispatch).then(() => {
                if (callback) callback(true);
            }).catch(() => {
                if (callback) callback(false);
            });
        }).catch((error: unknown) => {
            const errors = error instanceof ValidationError
                ? (error.inner.length > 0 ? error.inner : [error])
                : [];
            for (const e of errors) {
                const path = _.toPath(e.path ?? '');
                formActions.touched(path);
                formActions.setError(path, e.message);
            }

            // A save that does nothing must say why: a required field that no
            // layout places gets its error written onto a field that renders no
            // widget (or none at all), so the save silently aborts with nothing
            // visible. Surface those blockers as a diagnostic.
            const invisibleBlockers = errors
                .map(e => _.toPath(e.path ?? '').join('.'))
                .filter(key => key && (!renderedFields[key] || renderedFields[key].excluded));
            if (invisibleBlockers.length > 0) {
                addMessage({
                    id: randomId(),
                    title: t("Save blocked"),
                    message: t("Required field(s) with no visible input: ") + invisibleBlockers.join(', '),
                    category: "validation",
                    variant: "error",
                    readableOnUi: true,
                    source: "client",
                    timestamp: new Date().toISOString(),
                    details: t("The field is required by the schema but is not placed in any form layout, so it cannot be filled or corrected."),
                });
            }

            if (callback) callback(false);
        });

        savingForm.current = false;
    };

    const validateSync = (): FormError[] => {
        let toValidate: IValues = { _hid: "" };
        for (const [fieldPath, field] of Object.entries(renderedFields)) {
            if (field.value === null || field.value === undefined || field.excluded) continue;
            _.set(toValidate, _.toPath(fieldPath), _.cloneDeep(field.value));
        }

        try {
            getSchemaValidation(schema).validateSync(toValidate, { abortEarly: false });
            return [];
        } catch (err) {
            if (err instanceof ValidationError) {
                return err.inner.map(e => ({ fieldPath: e.path ?? '', error: e.message }));
            }
            return [];
        }
    };

    useImperativeHandle(ref, () => ({
        saved,
        validate,
        validateSync,
        hasUserEdits: () => Object.values(renderedFields).some((field) => (field?.edits?.length ?? 0) > 0),
    }));

    // Explicit opt-out for hosts that persist through onChange (e.g. the
    // designer sidebars) and for callers that take the action through the
    // Form's `actionRef` — the Save button would be dead UI there. The ref
    // alone says nothing: the Form always holds one for "Save changes?".
    if (showSaveButton === false) {
        return null;
    }

    return <Button onClick={() => saved()}><T>Save</T></Button>;
});

export default FormAction;