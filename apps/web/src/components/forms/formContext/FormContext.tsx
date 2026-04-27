import type { IUser, FieldPath, FormFieldStates, IFormFieldState, IFormState, ISchema, IValues, IFieldMultiple } from 'herp-types';
import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { atomFamily } from 'jotai/utils';
import { produce } from 'immer';
import * as _ from 'lodash';
import { ValidationError } from 'yup';
import { FormValidationModes } from 'herp-types';
import { schemaRunner } from './schemaRunner';
import { generateFieldState } from './generateFieldState';
import { getFieldValidation } from '../SchemaValidator';
import { getFieldSettingsBySchemaPath } from './getFieldSettings';

// ── Types ─────────────────────────────────────────────────────────────

type FormId = string;

export type FormStateActions =
    | { type: "SET_ERROR"; error: string; fieldPath: FieldPath }
    | { type: "REMOVE_ALL_ERRORS" }
    | { type: "CLEAR_COLLABORATION" }
    | { type: "REMOVE_ERROR"; fieldPath: FieldPath }
    | { type: "SHOW_ERROR"; fieldPath: FieldPath }
    | { type: "SET_EDITORS"; fieldPath: FieldPath; users: Array<string> }
    | { type: "TOUCHED"; fieldPath: FieldPath }
    | { type: "VALIDATE_ALL" }
    | { type: "SET_PRESENCE"; users: IFormState["presence"] }
    | { type: "SET_COLLABORATORS"; users: IFormState["collaborators"] }
    | { type: "SET_RENDERED_FIELDS"; renderedFields: IFormState["renderedFields"]; collaborators: IFormState["collaborators"] }
    | { type: "SET_VALUE"; value: unknown; silent?: boolean; fieldPath: FieldPath; userId?: string; meta?: { [key: string]: unknown }; excluded?: boolean }
    | { type: "ADD_VALUE_TO_MULTIPLE"; schemaPath: FieldPath; value?: unknown; silent?: boolean; fieldPath: FieldPath; userId?: string; meta?: { [key: string]: unknown }; excluded?: boolean }
    | { type: "REMOVE_VALUE_FROM_MULTIPLE"; schemaPath: FieldPath; value?: unknown; silent?: boolean; fieldPath: FieldPath; userId?: string; meta?: { [key: string]: unknown }; excluded?: boolean }
    | { type: "SET_FOCUS"; silent?: boolean; fieldPath: FieldPath; userId?: string; meta?: { [key: string]: unknown }; excluded?: boolean }
    | { type: "SET_BLOCK"; selectedKey?: string; silent?: boolean; fieldPath: FieldPath; userId?: string; meta?: { [key: string]: unknown }; excluded?: boolean };

interface IFormMeta {
    _hid: IFormState["_hid"];
    name: IFormState["name"];
    layouts?: IFormState["layouts"];
    schema: ISchema;           // filtered to form slots
    schemaComplete: ISchema;   // full original schema
    user: IUser;
    initialValues: IValues;
    collaborationId?: string;
    formConfiguration: IFormState["formConfiguration"];
    debug: boolean;
}

// ── Atoms ─────────────────────────────────────────────────────────────

/** Per-form meta (rare changes). Keyed by formId. */
const formMetaAtom = atom<Record<FormId, IFormMeta>>({});
formMetaAtom.debugLabel = 'Form:meta';

/** Per-form list of registered field paths. Used for iteration (VALIDATE_ALL etc.)
 *  and for cleanup on unmount. */
const fieldPathsAtom = atom<Record<FormId, string[]>>({});
fieldPathsAtom.debugLabel = 'Form:fieldPaths';

/** Per-form collaborators (multi-user presence tracking). */
const collaboratorsAtom = atom<Record<FormId, IFormState["collaborators"]>>({});
collaboratorsAtom.debugLabel = 'Form:collaborators';

/** Per-form presence list. */
const presenceAtom = atom<Record<FormId, IFormState["presence"]>>({});
presenceAtom.debugLabel = 'Form:presence';

/** Per-field state. Each (formId, fieldPath) gets its own atom -- keystrokes on one
 *  field only re-render consumers of THAT field. */
const fieldKey = (formId: FormId, fieldPath: string): string => `${formId}::${fieldPath}`;

const fieldStateAtomFamily = atomFamily((_key: string) => {
    const a = atom<IFormFieldState | undefined>(undefined);
    a.debugLabel = `Form:field:${_key}`;
    return a;
});

// ── Helpers ───────────────────────────────────────────────────────────

const regExpEscape = (expression: string) => expression.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');

/** Validate a field value against its schema. Mutates the provided field state
 *  (error, value) via the immer draft it was obtained from. */
function validateField(
    fieldState: IFormFieldState,
    value: unknown,
    formConfiguration: IFormState["formConfiguration"],
    allFields: Record<string, IFormFieldState>,
    schema: ISchema,
): boolean {
    const field = getFieldSettingsBySchemaPath(schema, fieldState.schemaPath);
    if (!field) return true;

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
            console.log("Unintended error in value validation", e);
        }
        return false;
    }
}

/** Build the initial Record<path, IFormFieldState> for the form's schema + values. */
function stateValueBuilder(schema: ISchema, values: IValues, formConfiguration: IFormState["formConfiguration"]): FormFieldStates {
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

/** Collect all current field states for a form from the per-field atoms. */
function collectAllFields(
    get: (a: any) => any,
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
 *  state actually changed (reference inequality). */
function writeFieldStates(
    get: (a: any) => any,
    set: (a: any, v: any) => void,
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

/** Add the user to collaborators if they're present but not yet listed. Used by
 *  actions that track which user edited a field. */
function presenceToCollaborator(
    get: (a: any) => any,
    set: (a: any, v: any) => void,
    formId: FormId,
    editUser: string,
): void {
    const collaborators = get(collaboratorsAtom)[formId] ?? [];
    if (collaborators.find((c: any) => c.user._hid === editUser)) return;
    const presence = get(presenceAtom)[formId] ?? [];
    const presenceUser = presence.find((p: any) => p.user._hid === editUser);
    if (!presenceUser) return;
    set(collaboratorsAtom, {
        ...get(collaboratorsAtom),
        [formId]: [...collaborators, presenceUser],
    });
}

// ── Action Atoms ──────────────────────────────────────────────────────

type FieldActionBase = { formId: FormId; fieldPath: FieldPath };

const setErrorActionAtom = atom(null, (get, set, p: FieldActionBase & { error: string }) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr) return;
    set(fieldStateAtomFamily(key), { ...curr, error: p.error });
});

const removeErrorActionAtom = atom(null, (get, set, p: FieldActionBase) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr || curr.error === null) return;
    set(fieldStateAtomFamily(key), { ...curr, error: null });
});

const removeAllErrorsActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
    const paths = get(fieldPathsAtom)[p.formId] ?? [];
    for (const path of paths) {
        const key = fieldKey(p.formId, path);
        const curr = get(fieldStateAtomFamily(key));
        if (curr && curr.error !== null) {
            set(fieldStateAtomFamily(key), { ...curr, error: null });
        }
    }
});

const showErrorActionAtom = atom(null, (get, set, p: FieldActionBase) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr || curr.errorShow) return;
    set(fieldStateAtomFamily(key), { ...curr, errorShow: true });
});

const clearCollaborationActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
    const paths = get(fieldPathsAtom)[p.formId] ?? [];
    for (const path of paths) {
        const key = fieldKey(p.formId, path);
        const curr = get(fieldStateAtomFamily(key));
        if (curr && curr.edits.length > 0) {
            set(fieldStateAtomFamily(key), { ...curr, edits: [] });
        }
    }
});

const touchedActionAtom = atom(null, (get, set, p: FieldActionBase) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const pathStr = p.fieldPath.join(".");
    const key = fieldKey(p.formId, pathStr);
    const curr = get(fieldStateAtomFamily(key));
    if (!curr) return;

    // Validate in a draft so parent-propagated errors also get set.
    const all = collectAllFields(get, p.formId);
    const nextAll = produce(all, draft => {
        const draftField = draft[pathStr];
        if (!draftField) return;
        draftField.touched = true;
        draftField.errorShow = true;
        validateField(draftField, draftField.value, meta.formConfiguration, draft, meta.schema);
    });
    writeFieldStates(get, set, p.formId, nextAll);
});

const validateAllActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const all = collectAllFields(get, p.formId);
    const nextAll = produce(all, draft => {
        for (const key of Object.keys(draft)) {
            draft[key].errorShow = true;
            validateField(draft[key], draft[key].value, meta.formConfiguration, draft, meta.schema);
        }
    });
    writeFieldStates(get, set, p.formId, nextAll);
});

const setValueActionAtom = atom(null, (get, set, p: FieldActionBase & { value: unknown; userId?: string; silent?: boolean }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const pathStr = p.fieldPath.join(".");
    const key = fieldKey(p.formId, pathStr);
    const currField = get(fieldStateAtomFamily(key));
    if (!currField) return;
    // Skip when value unchanged
    if (p.value === currField.value) return;

    const all = collectAllFields(get, p.formId);
    const nextAll = produce(all, draft => {
        const df = draft[pathStr];
        if (!df) return;
        df.value = p.value;
        df.changed = true;
        df.touched = true;
        validateField(df, p.value, meta.formConfiguration, draft, meta.schema);

        // Cascade: if path contains array indices, update parent array's cumulative value
        p.fieldPath.forEach((segment, i) => {
            if (!isNaN(Number(segment))) {
                const pathOfArray = p.fieldPath.slice(0, i);
                const pathOfValue = p.fieldPath.slice(i);
                const arrayField = draft[pathOfArray.join(".")];
                if (arrayField && typeof arrayField.value === "object") {
                    _.set(arrayField.value as object, pathOfValue, p.value);
                }
            }
        });

        if (!p.silent) {
            // SETTING EDIT USER
            const editUser = p.userId ?? meta.user._hid;
            const idx = df.edits.findIndex(e => e.userId === editUser);
            if (idx >= 0) df.edits.splice(idx, 1);
            df.edits.push({ userId: editUser });
        }
    });
    writeFieldStates(get, set, p.formId, nextAll);

    if (!p.silent) {
        const editUser = p.userId ?? meta.user._hid;
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

const setBlockActionAtom = atom(null, (get, set, p: FieldActionBase & { selectedKey?: string; silent?: boolean; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const pathStr = p.fieldPath.join(".");
    const key = fieldKey(p.formId, pathStr);
    const currField = get(fieldStateAtomFamily(key));
    if (!currField) return;
    if (p.selectedKey === currField.value) return;

    const all = collectAllFields(get, p.formId);
    const nextAll = produce(all, draft => {
        const df = draft[pathStr];
        if (!df) return;
        df.value = p.selectedKey;
        df.changed = true;
        df.touched = true;

        if (!p.selectedKey) return;

        // Exclude all children except the selected block's subtree
        const pathBlockList: string[] = [];
        for (const fp of Object.keys(draft)) {
            // Skip fields already handled by a nested block marked in pathBlockList
            if (pathBlockList.filter(b => fp.startsWith(b)).length > 0) continue;

            if (fp.startsWith(pathStr)) {
                draft[fp].excluded = true;
            }

            const pathToInclude = [pathStr, p.selectedKey].join(".");
            if (fp.startsWith(pathToInclude)) {
                const blockField = getFieldSettingsBySchemaPath(meta.schema, draft[fp].schemaPath);
                if (blockField?.fieldType === "block") {
                    pathBlockList.push(fp);
                }
                draft[fp].excluded = false;
            }
        }

        // Cascade into parent array value if this field is inside a multiple
        p.fieldPath.forEach((segment, i) => {
            if (!isNaN(Number(segment))) {
                const pathOfArray = p.fieldPath.slice(0, i);
                const pathOfValue = p.fieldPath.slice(i);
                const arrayField = draft[pathOfArray.join(".")];
                if (arrayField && typeof arrayField.value === "object") {
                    _.set(arrayField.value as object, pathOfValue, {});
                }
            }
        });

        // SETTING EDIT USER
        const editUser = p.userId ?? meta.user._hid;
        const idx = df.edits.findIndex(e => e.userId === editUser);
        if (idx >= 0) df.edits.splice(idx, 1);
        df.edits.push({ userId: editUser });
    });
    writeFieldStates(get, set, p.formId, nextAll);

    if (p.selectedKey) {
        const editUser = p.userId ?? meta.user._hid;
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

const setEditorsActionAtom = atom(null, (get, set, p: FieldActionBase & { users: string[] }) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr) return;

    const next = p.users.map(userId => ({ userId }));
    const same = curr.edits.length === next.length && curr.edits.every((e, i) => e.userId === next[i].userId);
    if (same) return;

    set(fieldStateAtomFamily(key), { ...curr, edits: next });
});

const setFocusActionAtom = atom(null, (get, set, p: { formId: FormId; fieldPath: FieldPath; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const userId = p.userId ?? meta.user._hid;
    const nextPath = p.fieldPath.length > 0 ? p.fieldPath.join(".") : "";

    // Find current focused field for this user, if any
    const paths = get(fieldPathsAtom)[p.formId] ?? [];
    let currentPath: string | null = null;
    for (const fp of paths) {
        const fs = get(fieldStateAtomFamily(fieldKey(p.formId, fp)));
        if (fs?.focus.some(f => f.userId === userId)) {
            currentPath = fp;
            break;
        }
    }

    if (currentPath === nextPath) return;

    // Remove focus from old
    if (currentPath) {
        const oldKey = fieldKey(p.formId, currentPath);
        const old = get(fieldStateAtomFamily(oldKey));
        if (old) {
            const focus = old.focus.filter(f => f.userId !== userId);
            set(fieldStateAtomFamily(oldKey), { ...old, focus });
        }
    }

    // Add focus to new
    if (nextPath) {
        const newKey = fieldKey(p.formId, nextPath);
        const next = get(fieldStateAtomFamily(newKey));
        if (next) {
            set(fieldStateAtomFamily(newKey), { ...next, focus: [...next.focus, { userId }] });
        }
    }
});

const addValueToMultipleActionAtom = atom(null, (get, set, p: FieldActionBase & { schemaPath: FieldPath; value?: unknown; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const cumulativePath = p.fieldPath.join(".");
    const cumulativeKey = fieldKey(p.formId, cumulativePath);
    const cumulative = get(fieldStateAtomFamily(cumulativeKey));
    if (!cumulative) return;

    const all = collectAllFields(get, p.formId);

    // Build the new field states via generateFieldState into a mutable draft
    const nextAll = produce(all, draft => {
        draft[cumulativePath].changed = true;

        // Find existing entries to compute next index
        const filterSearch = new RegExp("^" + regExpEscape(cumulativePath) + ".[0-9]+$");
        const arrayEntries = Object.keys(draft).filter(fp => fp.match(filterSearch));

        const field = getFieldSettingsBySchemaPath(meta.schema, p.schemaPath);
        if (!field || field.fieldType !== "multiple" || !field.items) return;

        generateFieldState({
            field: (field as IFieldMultiple).items,
            value: p.value ? p.value : "",
            path: [...p.fieldPath, arrayEntries.length.toString()],
            renderedFieldsStates: draft,
            schemaPath: [...p.schemaPath, "items"],
            formConfiguration: meta.formConfiguration,
        });

        // Update cumulative array value
        const cumValue = draft[cumulativePath].value;
        if (Array.isArray(cumValue)) {
            draft[cumulativePath].value = [...cumValue, p.value ? p.value : ""];
        } else {
            draft[cumulativePath].value = [p.value ? p.value : ""];
        }

        // SETTING EDIT USER
        const editUser = p.userId ?? meta.user._hid;
        const idx = draft[cumulativePath].edits.findIndex(e => e.userId === editUser);
        if (idx >= 0) draft[cumulativePath].edits.splice(idx, 1);
        draft[cumulativePath].edits.push({ userId: editUser });
    });

    // Register newly added field paths in fieldPathsAtom
    const oldPaths = get(fieldPathsAtom)[p.formId] ?? [];
    const newPaths = Object.keys(nextAll).filter(k => !oldPaths.includes(k));
    if (newPaths.length > 0) {
        set(fieldPathsAtom, { ...get(fieldPathsAtom), [p.formId]: [...oldPaths, ...newPaths] });
    }

    writeFieldStates(get, set, p.formId, nextAll);

    const editUser = p.userId ?? meta.user._hid;
    presenceToCollaborator(get, set, p.formId, editUser);
});

const removeValueFromMultipleActionAtom = atom(null, (get, set, p: FieldActionBase & { schemaPath: FieldPath; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;

    const all = collectAllFields(get, p.formId);
    const parentPath = p.fieldPath.slice(0, -1).join(".");
    const pathStr = p.fieldPath.join(".");

    // Compute next state in a draft so index-shift logic can manipulate a consistent view
    const nextAll = produce(all, draft => {
        if (draft[parentPath]) draft[parentPath].changed = true;
        if (draft[pathStr]) draft[pathStr].changed = true;

        // Find all array entries under the parent
        const arrayEntries = Object.keys(draft).filter(fp => fp.match(new RegExp("^" + regExpEscape(parentPath) + ".[0-9]+$")));
        const keysToRemove = Object.keys(draft).filter(fp => fp.match(new RegExp("^" + regExpEscape(pathStr))));
        for (const key of keysToRemove) delete draft[key];

        // Re-index entries after the removed one, shifting down by 1
        const removedIndex = Number(p.fieldPath[p.fieldPath.length - 1]);
        for (const ePath of arrayEntries) {
            const elementPath: FieldPath = ePath.split(".");
            const currentIndex = Number(elementPath[elementPath.length - 1]);
            if (currentIndex > removedIndex) {
                const keysToSwap = Object.keys(draft).filter(fp => fp.match(new RegExp("^" + regExpEscape(elementPath.join(".")))));
                for (const oldKey of keysToSwap) {
                    const newKey = oldKey.replace(
                        new RegExp("^" + regExpEscape(elementPath.join("."))),
                        elementPath.slice(0, -1).join(".") + "." + (currentIndex - 1),
                    );
                    draft[newKey] = draft[oldKey];
                    delete draft[oldKey];
                }
            }
        }

        // Update cumulative array value
        const cumulative = draft[parentPath];
        if (cumulative) {
            if (Array.isArray(cumulative.value)) {
                cumulative.value = cumulative.value.filter((_item, index) => index !== removedIndex);
            } else {
                cumulative.value = [];
            }
            // SETTING EDIT USER
            const editUser = p.userId ?? meta.user._hid;
            const idx = cumulative.edits.findIndex(e => e.userId === editUser);
            if (idx >= 0) cumulative.edits.splice(idx, 1);
            cumulative.edits.push({ userId: editUser });
        }
    });

    // Determine which paths were removed from the registry
    const oldPaths = get(fieldPathsAtom)[p.formId] ?? [];
    const newPathsSet = new Set(Object.keys(nextAll));
    const removedPaths = oldPaths.filter((k: string) => !newPathsSet.has(k));
    const remainingPaths = oldPaths.filter((k: string) => newPathsSet.has(k));
    const addedFromReindex = Object.keys(nextAll).filter(k => !remainingPaths.includes(k));
    const mergedPaths = [...remainingPaths, ...addedFromReindex];

    set(fieldPathsAtom, { ...get(fieldPathsAtom), [p.formId]: mergedPaths });

    // Drop removed field atoms from the registry
    for (const rp of removedPaths) {
        fieldStateAtomFamily.remove(fieldKey(p.formId, rp));
    }

    writeFieldStates(get, set, p.formId, nextAll);

    const editUser = p.userId ?? meta.user._hid;
    const collaborationId = meta.collaborationId;
    if (collaborationId) {
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

const setPresenceActionAtom = atom(null, (get, set, p: { formId: FormId; users: IFormState["presence"] }) => {
    const curr = get(presenceAtom)[p.formId] ?? [];
    const next = p.users ?? [];

    const sameLength = curr.length === next.length;
    let sameUsers = sameLength;
    if (sameUsers) {
        const currIds = new Set(curr.map((e: any) => e.user?._hid?.toString()));
        for (const entry of next) {
            if (!currIds.has(entry.user?._hid?.toString())) {
                sameUsers = false;
                break;
            }
        }
    }
    if (sameUsers) return;

    set(presenceAtom, { ...get(presenceAtom), [p.formId]: next });
});

const setCollaboratorsActionAtom = atom(null, (get, set, p: { formId: FormId; users: IFormState["collaborators"] }) => {
    const curr = get(collaboratorsAtom)[p.formId] ?? [];
    if (_.isEqual(curr, p.users)) return;
    set(collaboratorsAtom, { ...get(collaboratorsAtom), [p.formId]: p.users });
});

const setRenderedFieldsActionAtom = atom(null, (get, set, p: { formId: FormId; renderedFields: IFormState["renderedFields"]; collaborators: IFormState["collaborators"] }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;

    if (p.renderedFields) {
        const oldPaths = get(fieldPathsAtom)[p.formId] ?? [];
        const incomingPaths = Object.keys(p.renderedFields);

        // For each incoming field, compare and update only if different. Preserve the
        // user's value when the same user is currently focused (yjs echoes can lag
        // behind fast typing and would otherwise rewind the cursor).
        for (const fieldName of incomingPaths) {
            const key = fieldKey(p.formId, fieldName);
            const prev = get(fieldStateAtomFamily(key));
            let next = p.renderedFields[fieldName];

            // Preserve user's value if they're currently focused (yjs echoes lag
            // behind fast typing and would rewind the cursor otherwise).
            if (prev && next && next.focus?.find(f => f.userId === meta.user._hid)) {
                next = { ...next, value: prev.value };
            }

            // Skip if content is deep-equal. Check happens AFTER focus-override so
            // we don't trigger an atom update (and re-render cascade) for echoes
            // that carry a stale value we just corrected.
            if (prev && next && _.isEqual(prev, next)) continue;

            set(fieldStateAtomFamily(key), next);
        }

        // Sync the paths registry so newly-added fields become iteratable
        const newPathsSet = new Set([...oldPaths, ...incomingPaths]);
        if (newPathsSet.size !== oldPaths.length) {
            set(fieldPathsAtom, { ...get(fieldPathsAtom), [p.formId]: Array.from(newPathsSet) });
        }
    }

    if (p.collaborators) {
        const curr = get(collaboratorsAtom)[p.formId] ?? [];
        if (!_.isEqual(curr, p.collaborators)) {
            set(collaboratorsAtom, { ...get(collaboratorsAtom), [p.formId]: p.collaborators });
        }
    }
});

// ── Instance Context ──────────────────────────────────────────────────

const FormInstanceContext = React.createContext<FormId | null>(null);

function useFormId(): FormId | null {
    return useContext(FormInstanceContext);
}

// ── Read Hooks (granular) ─────────────────────────────────────────────

function useMetaSlice<K extends keyof IFormMeta>(key: K): IFormMeta[K] | undefined {
    const formId = useFormId();
    const sliceAtom = useMemo(
        () => atom((get) => (formId ? get(formMetaAtom)[formId]?.[key] : undefined)),
        [formId, key],
    );
    return useAtomValue(sliceAtom);
}

export function useFormField(fieldPath: string): IFormFieldState | undefined {
    const formId = useFormId();
    const key = formId ? fieldKey(formId, fieldPath) : null;
    const a = useMemo(
        () => (key ? fieldStateAtomFamily(key) : atom<IFormFieldState | undefined>(undefined)),
        [key],
    );
    return useAtomValue(a);
}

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
 *  window-close guard, collaboration edits display). */
export function useFormAllFields(): Record<string, IFormFieldState> {
    const formId = useFormId();
    const aggAtom = useMemo(
        () => atom((get) => (formId ? collectAllFields(get as any, formId) : {})),
        [formId],
    );
    return useAtomValue(aggAtom);
}

export function useFormSchema(): ISchema {
    return useMetaSlice('schema') ?? {};
}

export function useFormSchemaComplete(): ISchema {
    return useMetaSlice('schemaComplete') ?? {};
}

export function useFormConfiguration(): IFormState["formConfiguration"] {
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

// ── Action Hook ───────────────────────────────────────────────────────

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

// ── onChange listener ─────────────────────────────────────────────────

type ListenerFunction = (state: IFormState) => void;

/** Fires the callback whenever any part of the form state changes (field value,
 *  meta, collaborators, presence). Uses an aggregated atom internally -- only
 *  use if you really need change notifications. The callback is kept in a ref
 *  so inline arrow functions from consumers don't cause spurious re-fires. */
export function useFormOnChange(callback: ListenerFunction): void {
    const formId = useFormId();

    const aggAtom = useMemo(() => atom((get) => {
        if (!formId) return undefined;
        const meta = get(formMetaAtom)[formId];
        if (!meta) return undefined;
        const renderedFields = collectAllFields(get as any, formId);
        const collaborators = get(collaboratorsAtom)[formId] ?? [];
        const presence = get(presenceAtom)[formId] ?? [];
        return {
            _hid: meta._hid,
            name: meta.name,
            layouts: meta.layouts,
            liveChanges: [] as any,
            presence,
            collaborators,
            schema: meta.schema,
            schemaComplete: meta.schemaComplete,
            user: meta.user,
            renderedFields,
            initialValues: meta.initialValues,
            debug: meta.debug,
            collaborationId: meta.collaborationId,
            formConfiguration: meta.formConfiguration,
        } as IFormState;
    }), [formId]);

    const state = useAtomValue(aggAtom);

    // Keep the callback in a ref so callers can pass inline arrow functions without
    // triggering spurious effect re-fires. The effect only runs when state changes.
    const callbackRef = useRef(callback);
    callbackRef.current = callback;

    useEffect(() => {
        if (state) callbackRef.current(state);
    }, [state]);
}

// ── Seed / Cleanup action atoms ───────────────────────────────────────

const seedFormActionAtom = atom(null, (_get, set, p: { formId: FormId; meta: IFormMeta; fields: Record<string, IFormFieldState> }) => {
    set(formMetaAtom, (prev) => ({ ...prev, [p.formId]: p.meta }));
    set(fieldPathsAtom, (prev) => ({ ...prev, [p.formId]: Object.keys(p.fields) }));
    set(collaboratorsAtom, (prev) => ({ ...prev, [p.formId]: [] }));
    set(presenceAtom, (prev) => ({ ...prev, [p.formId]: [] }));
    for (const [path, state] of Object.entries(p.fields)) {
        set(fieldStateAtomFamily(fieldKey(p.formId, path)), state);
    }
});

const cleanupFormActionAtom = atom(null, (_get, set, p: { formId: FormId }) => {
    set(fieldPathsAtom, (prev) => {
        const paths = prev[p.formId] ?? [];
        for (const path of paths) {
            fieldStateAtomFamily.remove(fieldKey(p.formId, path));
        }
        const { [p.formId]: _removed, ...rest } = prev;
        return rest;
    });
    set(formMetaAtom, (prev) => {
        const { [p.formId]: _removed, ...rest } = prev;
        return rest;
    });
    set(collaboratorsAtom, (prev) => {
        const { [p.formId]: _removed, ...rest } = prev;
        return rest;
    });
    set(presenceAtom, (prev) => {
        const { [p.formId]: _removed, ...rest } = prev;
        return rest;
    });
});

// ── Provider ──────────────────────────────────────────────────────────

let instanceCounter = 0;

interface FormProviderProps {
    name: IFormState["name"];
    _hid: IFormState["_hid"];
    layouts?: IFormState["layouts"];
    values: IValues;
    schema: ISchema;
    user: IUser;
    collaborationId?: string;
    formConfiguration?: Partial<IFormState["formConfiguration"]>;
    children: React.ReactNode;
}

export function FormProvider(props: FormProviderProps) {
    const instanceId = useMemo(() => `form-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps

    const seed = useSetAtom(seedFormActionAtom);
    const cleanup = useSetAtom(cleanupFormActionAtom);

    // Synchronous initialization on first render so children see populated state on their first render.
    const initRef = useRef(false);
    if (!initRef.current) {
        initRef.current = true;

        // Build schema filtered to layout slots (same logic as pre-migration)
        let formSchema: ISchema = {};
        const mainLayout = props.layouts?.find((layout) => layout.for === undefined);
        if (mainLayout) {
            for (const slot of mainLayout.slots) {
                if (!slot.element) continue;
                for (const [fieldName, field] of Object.entries(props.schema)) {
                    const elementHid = typeof slot.element === "object" ? slot.element._hid.toString() : slot.element.toString();
                    if (field._hid === elementHid) {
                        formSchema[fieldName] = field;
                    }
                }
            }
        }
        if (!mainLayout) {
            formSchema = props.schema;
        }

        const formConfiguration: IFormState["formConfiguration"] = {
            mode: FormValidationModes.create,
            ...(props.formConfiguration ?? {}),
        };

        const meta: IFormMeta = {
            _hid: props._hid,
            name: props.name,
            layouts: props.layouts,
            schema: formSchema,
            schemaComplete: props.schema,
            user: props.user,
            initialValues: props.values,
            collaborationId: props.collaborationId,
            formConfiguration,
            debug: false,
        };

        const initialFields = stateValueBuilder(formSchema, props.values, formConfiguration);
        seed({ formId: instanceId, meta, fields: initialFields });
    }

    // Cleanup on unmount -- drop this instance's slices and atomFamily entries.
    useEffect(() => {
        return () => cleanup({ formId: instanceId });
    }, [instanceId, cleanup]);

    return (
        <FormInstanceContext.Provider value={instanceId}>
            {props.children}
        </FormInstanceContext.Provider>
    );
}
