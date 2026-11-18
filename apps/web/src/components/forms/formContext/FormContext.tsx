/**
 * @file Public API barrel for FormContext. The implementation is split across:
 *   - atoms.ts             primitive atoms + atomFamily + types + InstanceContext
 *   - validation.ts        validateField / stateValueBuilder helpers
 *   - internalHelpers.ts   shared get/set helpers used by action atoms
 *   - actions.ts           write-only action atoms (granular per concern)
 *   - hooks.ts             read hooks (useFormField, useFormSchema, ...)
 *   - useFormActions.ts    composite action hook
 *   - useFormOnChange.ts   change-listener hook
 *   - Provider.tsx         FormProvider component
 */

// Public read hooks
export {
    useFormId,
    useFormField,
    useFormFieldPaths,
    useFormAllFields,
    useFormErrorCount,
    useFormDirtyCount,
    useFormSchema,
    useFormSchemaComplete,
    useFormConfiguration,
    useFormUser,
    useFormInitialValues,
    useFormLayouts,
    useFormCollaborationId,
    useFormDebug,
    useFormHid,
    useFormName,
    useFormCollaborators,
    useFormPresence,
} from './hooks';

// Composite action hook + interface
export { useFormActions, type FormActions } from './useFormActions';

// Change-listener hook
export { useFormOnChange } from './useFormOnChange';

// Provider component
export { FormProvider } from './Provider';

// Action type union (kept for the dispatch adapter in FormAction.tsx)
export type { FormStateActions } from './actions';
