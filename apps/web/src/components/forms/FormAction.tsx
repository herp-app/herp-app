import { IValues } from "../../app/IApp";
import { useFormDispatch, useFormState, FormStateActions } from "./formContext/FormContext";
import * as _ from "lodash";
import { getUntrackedObject } from 'react-tracked';
import { getSchemaValidation } from "./SchemaValidator";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { socketSend } from "../../utils/useWebSocket";
import { CollaborationEventsClient } from "./collaboration/IFormCollaborationShared";
import { IFieldDocument } from "../fields/types/IFieldDocuments";
import { IFieldBlock } from "../fields/types/IFieldBlock";
import { IField } from "../fields/IFields";
import { isOfType } from "../../utils/helper";
import { ISchema } from "../fields/ISchema";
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

type Props = {
    onSubmit?: FormActionSubmit;
    onChange?: FormActionChange;
    contextKey?: string;
}

export type FormActionRef = {
    saved: (callback?: (success: boolean) => void) => void;
    validate: () => void;
}

const FormAction = forwardRef((props: Props, ref: React.Ref<FormActionRef>) => {
    const { onSubmit, onChange, contextKey } = props;
    const {renderedFields, schema, collaborationId, formConfiguration} = useFormState();
    const dispatch = useFormDispatch();
    const lastChangedValues = useRef<IValues>();
    const formTouched = useRef(false);
    const [, setContext] = useDataContextSet(contextKey ? contextKey : "formValues");
    const savingForm = useRef(false);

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

            // Store changed data in form context
            setContext(toSave);
        }
    }, [renderedFields, onChange, setContext]);

    const validate = () => {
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
                    if (collaborationId) {
                        socketSend<CollaborationEventsClient["close"]>("close", "/formCollaboration")({
                            collaborationId,
                        });
                    }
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

    useImperativeHandle(ref, () => ({
        saved,
        validate,
    }));

    if (ref) {
        return null;
    }

    return <Button onClick={() => saved()}><T>Save</T></Button>;
});

export default FormAction;