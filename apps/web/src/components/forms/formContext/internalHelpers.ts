import type { IFormFieldState } from 'herp-types';
import type { Getter, Setter } from 'jotai';
import { isEqual } from 'lodash';
import {
    type FormId,
    fieldKey,
    fieldStateAtomFamily,
    fieldPathsAtom,
    collaboratorsAtom,
    presenceAtom,
} from './atoms';

/**
 * @file Shared get/set helpers of the form state, used by the action atoms and the read hooks:
 * collect and write the per-field atoms, reconcile the path registry, track collaborators from
 * presence, and decide whether a field holds unsaved changes (dirty).
 */

/** Whether a field holds an unsaved change: changed through the form (sticky until the next
 *  seed), not excluded, and its value differs from the initial one — the refined form of
 *  `value !== initialValue`, so typing a value back to the loaded one is not a change. */
export function isFieldDirty(state: Pick<IFormFieldState, 'changed' | 'excluded' | 'value' | 'initialValue'>): boolean {
    return state.changed && !state.excluded && !isEqual(state.value, state.initialValue);
}

/** Collect all current field states for a form from the per-field atoms.
 *  Returns a fresh Record built from the registered paths. */
export function collectAllFields(
    get: Getter,
    formId: FormId,
): Record<string, IFormFieldState> {
    const paths = get(fieldPathsAtom)[formId] ?? [];
    const result: Record<string, IFormFieldState> = {};
    for (const p of paths) {
        const state = get(fieldStateAtomFamily(fieldKey(formId, p)));
        if (state) result[p] = state;
    }
    return result;
}

/** Write multiple field states back to per-field atoms. Only sets atoms whose
 *  state actually changed (reference inequality -- immer's structural sharing
 *  guarantees unchanged fields keep the same reference). */
export function writeFieldStates(
    get: Getter,
    set: Setter,
    formId: FormId,
    next: Record<string, IFormFieldState>,
): void {
    for (const [path, state] of Object.entries(next)) {
        const key = fieldKey(formId, path);
        const prev = get(fieldStateAtomFamily(key));
        if (prev !== state) {
            set(fieldStateAtomFamily(key), state);
        }
    }
}

/** Reconcile the form's path registry with the states an action produced.
 *  Existing paths keep their registration order (the value rebuild in
 *  FormAction relies on parents coming before their children), new ones are
 *  appended, and dropped ones are unregistered including their atomFamily
 *  entry. No-op when the path set is unchanged. */
export function syncFieldPaths(
    get: Getter,
    set: Setter,
    formId: FormId,
    next: Record<string, IFormFieldState>,
): void {
    const oldPaths = get(fieldPathsAtom)[formId] ?? [];
    const nextPaths = new Set(Object.keys(next));
    const kept = oldPaths.filter((p) => nextPaths.has(p));
    if (kept.length === oldPaths.length && kept.length === nextPaths.size) return;

    const added = Object.keys(next).filter((p) => !oldPaths.includes(p));
    set(fieldPathsAtom, { ...get(fieldPathsAtom), [formId]: [...kept, ...added] });

    for (const path of oldPaths) {
        if (!nextPaths.has(path)) fieldStateAtomFamily.remove(fieldKey(formId, path));
    }
}

/** Add the user to collaborators if they're present but not yet listed. Used by
 *  actions that track which user edited a field. No-op if the user isn't in
 *  presence (i.e. not currently connected). */
export function presenceToCollaborator(
    get: Getter,
    set: Setter,
    formId: FormId,
    editUser: string,
): void {
    const collaborators = get(collaboratorsAtom)[formId] ?? [];
    if (collaborators.find((c) => c.user._hid === editUser)) return;
    const presence = get(presenceAtom)[formId] ?? [];
    const presenceUser = presence.find((p) => p.user._hid === editUser);
    if (!presenceUser) return;
    set(collaboratorsAtom, {
        ...get(collaboratorsAtom),
        [formId]: [...collaborators, presenceUser],
    });
}
