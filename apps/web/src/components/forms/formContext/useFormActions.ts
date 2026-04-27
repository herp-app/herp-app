import type { FieldPath, IFormState } from 'herp-types';
import { useMemo } from 'react';
import { useSetAtom } from 'jotai';
import { useFormId } from './hooks';
import {
    setValueActionAtom,
    setBlockActionAtom,
    setErrorActionAtom,
    removeErrorActionAtom,
    removeAllErrorsActionAtom,
    showErrorActionAtom,
    clearCollaborationActionAtom,
    touchedActionAtom,
    validateAllActionAtom,
    setEditorsActionAtom,
    setFocusActionAtom,
    addValueToMultipleActionAtom,
    removeValueFromMultipleActionAtom,
    setPresenceActionAtom,
    setCollaboratorsActionAtom,
    setRenderedFieldsActionAtom,
} from './actions';

/** Public API surface for mutating form state. Methods are no-ops when no
 *  FormProvider is in scope (guard against early use). */
export interface FormActions {
    setValue: (p: { fieldPath: FieldPath; value: unknown; userId?: string; silent?: boolean }) => void;
    setBlock: (p: { fieldPath: FieldPath; selectedKey?: string; userId?: string; silent?: boolean }) => void;
    setError: (fieldPath: FieldPath, error: string) => void;
    removeError: (fieldPath: FieldPath) => void;
    removeAllErrors: () => void;
    showError: (fieldPath: FieldPath) => void;
    clearCollaboration: () => void;
    touched: (fieldPath: FieldPath) => void;
    validateAll: () => void;
    setEditors: (fieldPath: FieldPath, users: string[]) => void;
    setFocus: (fieldPath: FieldPath, userId?: string) => void;
    addValueToMultiple: (p: { fieldPath: FieldPath; schemaPath: FieldPath; value?: unknown; userId?: string }) => void;
    removeValueFromMultiple: (p: { fieldPath: FieldPath; schemaPath: FieldPath; userId?: string }) => void;
    setPresence: (users: IFormState["presence"]) => void;
    setCollaborators: (users: IFormState["collaborators"]) => void;
    setRenderedFields: (renderedFields: IFormState["renderedFields"], collaborators: IFormState["collaborators"]) => void;
}

/** Returns a stable object of all form mutation actions, scoped to the active
 *  FormProvider. Each method internally injects the form's instance ID so
 *  consumers don't need to know about it. */
export function useFormActions(): FormActions {
    const formId = useFormId();

    const setValue = useSetAtom(setValueActionAtom);
    const setBlock = useSetAtom(setBlockActionAtom);
    const setError = useSetAtom(setErrorActionAtom);
    const removeError = useSetAtom(removeErrorActionAtom);
    const removeAllErrors = useSetAtom(removeAllErrorsActionAtom);
    const showError = useSetAtom(showErrorActionAtom);
    const clearCollaboration = useSetAtom(clearCollaborationActionAtom);
    const touched = useSetAtom(touchedActionAtom);
    const validateAll = useSetAtom(validateAllActionAtom);
    const setEditors = useSetAtom(setEditorsActionAtom);
    const setFocus = useSetAtom(setFocusActionAtom);
    const addValueToMultiple = useSetAtom(addValueToMultipleActionAtom);
    const removeValueFromMultiple = useSetAtom(removeValueFromMultipleActionAtom);
    const setPresence = useSetAtom(setPresenceActionAtom);
    const setCollaborators = useSetAtom(setCollaboratorsActionAtom);
    const setRenderedFields = useSetAtom(setRenderedFieldsActionAtom);

    return useMemo<FormActions>(() => ({
        setValue: (p) => { if (formId) setValue({ formId, ...p }); },
        setBlock: (p) => { if (formId) setBlock({ formId, ...p }); },
        setError: (fieldPath, error) => { if (formId) setError({ formId, fieldPath, error }); },
        removeError: (fieldPath) => { if (formId) removeError({ formId, fieldPath }); },
        removeAllErrors: () => { if (formId) removeAllErrors({ formId }); },
        showError: (fieldPath) => { if (formId) showError({ formId, fieldPath }); },
        clearCollaboration: () => { if (formId) clearCollaboration({ formId }); },
        touched: (fieldPath) => { if (formId) touched({ formId, fieldPath }); },
        validateAll: () => { if (formId) validateAll({ formId }); },
        setEditors: (fieldPath, users) => { if (formId) setEditors({ formId, fieldPath, users }); },
        setFocus: (fieldPath, userId) => { if (formId) setFocus({ formId, fieldPath, userId }); },
        addValueToMultiple: (p) => { if (formId) addValueToMultiple({ formId, ...p }); },
        removeValueFromMultiple: (p) => { if (formId) removeValueFromMultiple({ formId, ...p }); },
        setPresence: (users) => { if (formId) setPresence({ formId, users }); },
        setCollaborators: (users) => { if (formId) setCollaborators({ formId, users }); },
        setRenderedFields: (renderedFields, collaborators) => { if (formId) setRenderedFields({ formId, renderedFields, collaborators }); },
    }), [
        formId,
        setValue, setBlock, setError, removeError, removeAllErrors, showError,
        clearCollaboration, touched, validateAll, setEditors, setFocus,
        addValueToMultiple, removeValueFromMultiple,
        setPresence, setCollaborators, setRenderedFields,
    ]);
}
