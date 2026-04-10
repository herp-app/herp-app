import type { FormStateActions } from "./formContext/FormContext";
import type { IField, IFieldBlock, IFieldDocument, ISchema, IValues } from "herp-types";
import { useFormDispatch, useFormState } from "./formContext/FormContext";
import * as _ from "lodash";
import { getUntrackedObject } from 'react-tracked';
import { getSchemaValidation } from "./SchemaValidator";
import { ValidationError } from "yup";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { isOfType } from "../../utils/helper";
import { isEqual } from "lodash";
import { useDataContextSet } from "../../app/dataContext/DataContext";
import { Button } from "@mui/material";
import T from "../translation/Translation";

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
}

export type FormActionRef = {
    saved: (callback?: (success: boolean) => void) => void;
    validate: () => void;
    validateSync: () => FormError[];
}

const FormAction = forwardRef((props: Props, ref: React.Ref<FormActionRef>) => {
    const { onSubmit, onChange, onErrors, contextKey } = props;
    const {renderedFields, schema, formConfiguration} = useFormState();
    const dispatch = useFormDispatch();
    const lastChangedValues = useRef<IValues>();
    const formTouched = useRef(false);
    const [, setContext] = useDataContextSet(contextKey ?? "formValues");
    const savingForm = useRef(false);
    const lastErrorsRef = useRef<string>('');

    useEffect(() => {
        if (savingForm.current) return;

        let toSave: IValues = { _hid: "" };
        const fields = getUntrackedObject(renderedFields);

        if (fields) {
            for (const [fieldPath, field] of Object.entries(fields)) {
                // when a field is changed then the form is touched
                if (field.changed) {
                    formTouched.current = true;
                }

                // skip undefined, excluded and fields with errors
                if (field.value === null || field.value === undefined || field.error || field.excluded) {
                    continue;
                }
                
                _.set(toSave, _.toPath(fieldPath), _.cloneDeep(field.value));
            }
        }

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
    }, [renderedFields, onChange, setContext]);

    // Report field errors to parent
    useEffect(() => {
        if (!onErrors) return;
        const fields = getUntrackedObject(renderedFields);
        if (!fields) return;

        const errors: FormError[] = Object.entries(fields)
            .filter(([, f]) => f.error && !f.excluded)
            .map(([path, f]) => ({ fieldPath: path, error: f.error as string }));

        const key = errors.map(e => `${e.fieldPath}:${e.error}`).join('|');
        if (key !== lastErrorsRef.current) {
            lastErrorsRef.current = key;
            onErrors(errors);
        }
    }); // no deps — run every render; lastErrorsRef guards against redundant calls

    const validate = () => {
        console.log("FORM Trigger validate all");
        dispatch({type: "VALIDATE_ALL"});
    }

    const saved = (callback?: (success: boolean) => void) => {
        savingForm.current = true;
        // Validate all fields separately
        dispatch({type: "VALIDATE_ALL"});

        let toSave: IValues = { _hid: "" };
        const fields = getUntrackedObject(renderedFields);
        const schemaDefinition = getUntrackedObject(schema);

        // build the data object from the rendered fields value
        if (!fields) {
            return {};
        }

        for (const [fieldPath, field] of Object.entries(fields)) {
            if (field.value === null || field.value === undefined || field.excluded) {
                continue;
            }
            _.set(toSave, _.toPath(fieldPath), _.cloneDeep(field.value));
        }
        if (!schemaDefinition) {
            return;
        }

        // Validate the data with the schema
        const validation = getSchemaValidation(schemaDefinition, {mode: formConfiguration?.mode});
        validation.validate(toSave).then(valid => {
            if (onSubmit) {
                onSubmit(valid as IValues, dispatch).then(() => {
                    if (callback) callback(true);
                }).catch((e) => {
                    if (callback) callback(false);
                    console.log("Error in Form validation", e);
                });
            }
        }).catch(error => {
            const path =  _.toPath(error.path);
            dispatch({type: "TOUCHED", fieldPath: path});
            dispatch({type: "SET_ERROR", fieldPath: path, error: error.message});
            if (callback) callback(false);
        });

        savingForm.current = false;
    }

    const validateSync = (): FormError[] => {
        const fields = getUntrackedObject(renderedFields);
        const schemaDefinition = getUntrackedObject(schema);
        if (!fields || !schemaDefinition) return [];

        let toValidate: IValues = { _hid: "" };
        for (const [fieldPath, field] of Object.entries(fields)) {
            if (field.value === null || field.value === undefined || field.excluded) continue;
            _.set(toValidate, _.toPath(fieldPath), _.cloneDeep(field.value));
        }

        try {
            getSchemaValidation(schemaDefinition).validateSync(toValidate, { abortEarly: false });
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
    }));

    if (ref) {
        return null;
    }

    return <Button onClick={() => saved()}><T>Save</T></Button>;
});

export default FormAction;