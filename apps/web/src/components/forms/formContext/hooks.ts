import type { IFormFieldState, IFormState, ISchema, IUser, IValues } from 'herp-types';
import type { IFormConfiguration } from '../FormInterfaces';
import { useContext, useMemo } from 'react';
import { atom, useAtomValue } from 'jotai';
import { FormValidationModes } from 'herp-types';
import {
    type FormId,
    type IFormMeta,
    fieldKey,
    fieldStateAtomFamily,
    fieldPathsAtom,
    formMetaAtom,
    collaboratorsAtom,
    presenceAtom,
    FormInstanceContext,
} from './atoms';
import { collectAllFields, isFieldDirty } from './internalHelpers';

/**
 * @file Read hooks of the form state: the form instance, single field states (the typing hot path),
 * field paths, aggregates (all fields, error and dirty counts) and slices
 * of the form meta. Each hook subscribes as narrowly as it can, so a keystroke re-renders only what
 * it changes.
 */

/** Returns the active form's instance ID, or null if no FormProvider is in scope. */
export function useFormId(): FormId | null {
    return useContext(FormInstanceContext);
}

/** Generic helper for reading a single slice of the form's meta atom.
 *  Re-renders only when the specific slice changes. */
function useMetaSlice<K extends keyof IFormMeta>(key: K): IFormMeta[K] | undefined {
    const formId = useFormId();
    const sliceAtom = useMemo(
        () => atom((get) => (formId ? get(formMetaAtom)[formId]?.[key] : undefined)),
        [formId, key],
    );
    return useAtomValue(sliceAtom);
}

/** Subscribe to a single field's state. Hot path for input widgets — only
 *  re-renders the consumer when THIS field's atom changes. */
export function useFormField(fieldPath: string): IFormFieldState | undefined {
    const formId = useFormId();
    const key = formId ? fieldKey(formId, fieldPath) : null;
    const a = useMemo(
        () => (key ? fieldStateAtomFamily(key) : atom<IFormFieldState | undefined>(undefined)),
        [key],
    );
    return useAtomValue(a);
}

/** List of registered field paths for the active form. Used for iteration. */
export function useFormFieldPaths(): string[] {
    const formId = useFormId();
    const sliceAtom = useMemo(
        () => atom((get) => (formId ? get(fieldPathsAtom)[formId] ?? [] : [])),
        [formId],
    );
    return useAtomValue(sliceAtom);
}

/** Aggregates all current field states into a single record. Re-renders on any
 *  field change -- only use for consumers that genuinely need all fields (save,
 *  collaboration edits display). */
export function useFormAllFields(): Record<string, IFormFieldState> {
    const formId = useFormId();
    const aggAtom = useMemo(
        () => atom((get) => (formId ? collectAllFields(get, formId) : {})),
        [formId],
    );
    return useAtomValue(aggAtom);
}

/** Number of fields among `fieldPaths` that carry an error and are not
 *  excluded. Subscribes to those atoms only — a per-container badge must not
 *  re-render on every keystroke anywhere in the form. */
export function useFormErrorCount(fieldPaths: string[]): number {
    const formId = useFormId();
    const pathsKey = fieldPaths.join('\u0000');
    const countAtom = useMemo(() => {
        const paths = pathsKey ? pathsKey.split('\u0000') : [];
        return atom((get) => {
            if (!formId) return 0;
            let count = 0;
            for (const path of paths) {
                const state = get(fieldStateAtomFamily(fieldKey(formId, path)));
                if (state?.error && !state.excluded) count++;
            }
            return count;
        });
    }, [formId, pathsKey]);
    return useAtomValue(countAtom);
}

/** Number of fields holding an unsaved change (`isFieldDirty`) among `fieldPaths`, or among all
 *  registered fields when omitted. A selector: the consumer re-renders only when the count
 *  changes, never on a keystroke that keeps it. */
export function useFormDirtyCount(fieldPaths?: string[]): number {
    const formId = useFormId();
    const pathsKey = fieldPaths ? fieldPaths.join('\u0000') : undefined;
    const countAtom = useMemo(() => {
        const fixedPaths = pathsKey === undefined ? undefined : pathsKey ? pathsKey.split('\u0000') : [];
        return atom((get) => {
            if (!formId) return 0;
            const paths = fixedPaths ?? get(fieldPathsAtom)[formId] ?? [];
            let count = 0;
            for (const path of paths) {
                const state = get(fieldStateAtomFamily(fieldKey(formId, path)));
                if (state && isFieldDirty(state)) count++;
            }
            return count;
        });
    }, [formId, pathsKey]);
    return useAtomValue(countAtom);
}

export function useFormSchema(): ISchema {
    return useMetaSlice('schema') ?? {};
}

export function useFormSchemaComplete(): ISchema {
    return useMetaSlice('schemaComplete') ?? {};
}

export function useFormConfiguration(): IFormConfiguration {
    return useMetaSlice('formConfiguration') ?? { mode: FormValidationModes.create };
}

export function useFormUser(): IUser {
    return useMetaSlice('user') ?? ({} as IUser);
}

export function useFormInitialValues(): IValues {
    return useMetaSlice('initialValues') ?? ({ _hid: '' } as IValues);
}

export function useFormLayouts(): IFormState["layouts"] {
    return useMetaSlice('layouts');
}

export function useFormCollaborationId(): string | undefined {
    return useMetaSlice('collaborationId');
}

export function useFormDebug(): boolean {
    return useMetaSlice('debug') ?? false;
}

export function useFormHid(): IFormState["_hid"] | undefined {
    return useMetaSlice('_hid');
}

export function useFormName(): string {
    return useMetaSlice('name') ?? '';
}

export function useFormCollaborators(): IFormState["collaborators"] {
    const formId = useFormId();
    const sliceAtom = useMemo(
        () => atom((get) => (formId ? get(collaboratorsAtom)[formId] ?? [] : [])),
        [formId],
    );
    return useAtomValue(sliceAtom);
}

export function useFormPresence(): IFormState["presence"] {
    const formId = useFormId();
    const sliceAtom = useMemo(
        () => atom((get) => (formId ? get(presenceAtom)[formId] ?? [] : [])),
        [formId],
    );
    return useAtomValue(sliceAtom);
}
