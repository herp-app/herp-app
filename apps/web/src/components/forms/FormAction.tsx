import type { FormStateActions } from "./formContext/FormContext";
import type { IField, IFieldBlock, IFieldDocument, ISchema, IValues } from "herp-types";
import { useCallback, useMemo } from "react";
import { useFormActions, useFormAllFields, useFormSchema, useFormConfiguration } from "./formContext/FormContext";
import * as _ from "lodash";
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
    const renderedFields = useFormAllFields();
    const schema = useFormSchema();
    const formConfiguration = useFormConfiguration();
    const formActions = useFormActions();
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

            // skip undefined, excluded and fields with errors
            if (field.value === null || field.value === undefined || field.error || field.excluded) {
                continue;
            }

            _.set(toSave, _.toPath(fieldPath), _.cloneDeep(field.value));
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
    }, [renderedFields, onChange, setContext, contextKey]);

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
    });

    const validate = useCallback(() => {
        console.log("FORM Trigger validate all");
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

        // Validate the data with the schema
        const validation = getSchemaValidation(schema, {mode: formConfiguration?.mode});
        // eslint-disable-next-line no-console
        console.log("[SAVE DBG] before yup.validate", {
            schemaKeys: Object.keys(schema ?? {}),
            toSaveKeys: Object.keys(toSave ?? {}),
            toSavePreview: (() => { try { return JSON.stringify(toSave).slice(0, 800); } catch { return "<unstringifiable>"; } })(),
            hasOnSubmit: !!onSubmit,
            formMode: formConfiguration?.mode,
        });
        validation.validate(toSave).then(valid => {
            // eslint-disable-next-line no-console
            console.log("[SAVE DBG] yup PASSED", {
                hasOnSubmit: !!onSubmit,
                validKeys: Object.keys(valid ?? {}),
            });
            if (!onSubmit) {
                // eslint-disable-next-line no-console
                console.warn("[SAVE DBG] no onSubmit wired → callback never fires, button hangs");
                return;
            }
            onSubmit(valid as IValues, dispatch).then(() => {
                if (callback) callback(true);
            }).catch((e) => {
                if (callback) callback(false);
                // eslint-disable-next-line no-console
                console.log("[SAVE DBG] onSubmit rejected", e);
            });
        }).catch(error => {
            // eslint-disable-next-line no-console
            console.log("[SAVE DBG] yup FAILED", {
                name: error?.name,
                type: error?.type,
                path: error?.path,
                message: error?.message,
                inner: Array.isArray(error?.inner) ? error.inner.map((e: any) => ({ path: e.path, type: e.type, message: e.message })) : undefined,
                value: (() => { try { return JSON.stringify(error?.value).slice(0, 400); } catch { return "<unstringifiable>"; } })(),
            });
            const path = _.toPath(error.path);
            formActions.touched(path);
            formActions.setError(path, error.message);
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
    }));

    if (ref) {
        return null;
    }

    return <Button onClick={() => saved()}><T>Save</T></Button>;
});

export default FormAction;