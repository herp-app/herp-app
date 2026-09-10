import type { FieldPath, FormFieldStates, IFieldMultiple, IFormFieldState, IFormState } from 'herp-types';
import { atom } from 'jotai';
import { produce } from 'immer';
import * as _ from 'lodash';
import { generateFieldState } from './generateFieldState';
import { getFieldSettingsBySchemaPath } from './getFieldSettings';
import { validateField, regExpEscape } from './validation';
import { collectAllFields, writeFieldStates, syncFieldPaths, presenceToCollaborator } from './internalHelpers';
import {
    type FormId,
    type IFormMeta,
    fieldKey,
    fieldStateAtomFamily,
    fieldPathsAtom,
    formMetaAtom,
    collaboratorsAtom,
    presenceAtom,
    localEditAtAtom,
} from './atoms';

// ── Action payload types ──────────────────────────────────────────────

type FieldActionBase = { formId: FormId; fieldPath: FieldPath };

/** Legacy action type union (kept for the dispatch adapter in FormAction.tsx
 *  which still routes generic action objects through onSubmit's dispatch). */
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

// ── Per-field error / UI atoms ────────────────────────────────────────

export const setErrorActionAtom = atom(null, (get, set, p: FieldActionBase & { error: string }) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr) return;
    set(fieldStateAtomFamily(key), { ...curr, error: p.error });
});

export const removeErrorActionAtom = atom(null, (get, set, p: FieldActionBase) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr || curr.error === null) return;
    set(fieldStateAtomFamily(key), { ...curr, error: null });
});

export const removeAllErrorsActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
    const paths = get(fieldPathsAtom)[p.formId] ?? [];
    for (const path of paths) {
        const key = fieldKey(p.formId, path);
        const curr = get(fieldStateAtomFamily(key));
        if (curr && curr.error !== null) {
            set(fieldStateAtomFamily(key), { ...curr, error: null });
        }
    }
});

export const showErrorActionAtom = atom(null, (get, set, p: FieldActionBase) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr || curr.errorShow) return;
    set(fieldStateAtomFamily(key), { ...curr, errorShow: true });
});

export const clearCollaborationActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
    const paths = get(fieldPathsAtom)[p.formId] ?? [];
    for (const path of paths) {
        const key = fieldKey(p.formId, path);
        const curr = get(fieldStateAtomFamily(key));
        if (curr && curr.edits.length > 0) {
            set(fieldStateAtomFamily(key), { ...curr, edits: [] });
        }
    }
});

export const touchedActionAtom = atom(null, (get, set, p: FieldActionBase) => {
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

export const validateAllActionAtom = atom(null, (get, set, p: { formId: FormId }) => {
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

// ── Value mutations ───────────────────────────────────────────────────

/**
 * Regenerate the field states below a container field (multiple / document)
 * from its new value.
 *
 * A widget may own a whole sub-tree and write it in one `setValue` on the
 * container path (the workflow dialog-button editor, filter/condition editors,
 * …). The states registered for the individual children then still carry the
 * previous values — and they win when FormAction rebuilds the value object,
 * because it writes parents first and children after. A toggled sub-value would
 * silently snap back, and a removed array entry would reappear.
 *
 * No-op for leaf fields: nothing is registered below them.
 */
function rebuildDescendants(
    draft: FormFieldStates,
    meta: IFormMeta,
    fieldPath: FieldPath,
    value: unknown,
): void {
    const pathStr = fieldPath.join(".");
    const descendants = Object.keys(draft).filter(fp => fp.startsWith(pathStr + "."));
    if (descendants.length === 0) return;

    const container = draft[pathStr];
    const field = getFieldSettingsBySchemaPath(meta.schema, container.schemaPath);
    if (!field) return;

    // Generated aside so the container's own (already mutated) state survives —
    // generateFieldState would otherwise reset its changed / touched / edits.
    const regenerated: FormFieldStates = {};
    generateFieldState({
        field,
        value,
        path: fieldPath,
        schemaPath: container.schemaPath,
        renderedFieldsStates: regenerated,
        excluded: container.excluded,
        formConfiguration: meta.formConfiguration,
    });

    for (const fp of descendants) delete draft[fp];
    for (const [fp, state] of Object.entries(regenerated)) {
        if (fp !== pathStr) draft[fp] = state;
    }
}

/**
 * How long a local value write outranks an incoming collaboration snapshot.
 * A snapshot is at most one round trip old when it arrives; on a slow link a
 * few seconds cover that with margin, while a remote edit of a field the user
 * stopped typing in still lands promptly.
 */
export const LOCAL_EDIT_GRACE_MS = 3000;

type SetLocalEditAt = (a: typeof localEditAtAtom, v: (prev: Record<string, number>) => Record<string, number>) => void;

/** Remember that the local user just wrote this field (see localEditAtAtom). */
function markLocalEdit(set: SetLocalEditAt, key: string) {
    set(localEditAtAtom, (prev) => ({ ...prev, [key]: Date.now() }));
}

export const setValueActionAtom = atom(null, (get, set, p: FieldActionBase & { value: unknown; userId?: string; silent?: boolean }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const pathStr = p.fieldPath.join(".");
    const key = fieldKey(p.formId, pathStr);
    const currField = get(fieldStateAtomFamily(key));
    if (!currField) return;
    if (p.value === currField.value) return;

    const all = collectAllFields(get, p.formId);
    const nextAll = produce(all, draft => {
        const df = draft[pathStr];
        if (!df) return;
        df.value = p.value;
        df.changed = true;
        df.touched = true;
        // Before validating, so the validation sees the fresh sub-tree.
        rebuildDescendants(draft, meta, p.fieldPath, p.value);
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
            const editUser = p.userId ?? meta.user._hid;
            const idx = df.edits.findIndex(e => e.userId === editUser);
            if (idx >= 0) df.edits.splice(idx, 1);
            df.edits.push({ userId: editUser });
        }
    });
    syncFieldPaths(get, set, p.formId, nextAll);
    writeFieldStates(get, set, p.formId, nextAll);
    if ((p.userId ?? meta.user._hid) === meta.user._hid) markLocalEdit(set, key);

    if (!p.silent) {
        const editUser = p.userId ?? meta.user._hid;
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

export const setBlockActionAtom = atom(null, (get, set, p: FieldActionBase & { selectedKey?: string; silent?: boolean; userId?: string }) => {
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

        const editUser = p.userId ?? meta.user._hid;
        const idx = df.edits.findIndex(e => e.userId === editUser);
        if (idx >= 0) df.edits.splice(idx, 1);
        df.edits.push({ userId: editUser });
    });
    writeFieldStates(get, set, p.formId, nextAll);
    if ((p.userId ?? meta.user._hid) === meta.user._hid) markLocalEdit(set, key);

    if (p.selectedKey) {
        const editUser = p.userId ?? meta.user._hid;
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

// ── Editors / focus ───────────────────────────────────────────────────

export const setEditorsActionAtom = atom(null, (get, set, p: FieldActionBase & { users: string[] }) => {
    const key = fieldKey(p.formId, p.fieldPath.join("."));
    const curr = get(fieldStateAtomFamily(key));
    if (!curr) return;

    const next = p.users.map(userId => ({ userId }));
    const same = curr.edits.length === next.length && curr.edits.every((e, i) => e.userId === next[i].userId);
    if (same) return;

    set(fieldStateAtomFamily(key), { ...curr, edits: next });
});

export const setFocusActionAtom = atom(null, (get, set, p: { formId: FormId; fieldPath: FieldPath; userId?: string }) => {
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

// ── Multiple-field operations ─────────────────────────────────────────

export const addValueToMultipleActionAtom = atom(null, (get, set, p: FieldActionBase & { schemaPath: FieldPath; value?: unknown; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;
    const cumulativePath = p.fieldPath.join(".");
    const cumulativeKey = fieldKey(p.formId, cumulativePath);
    const cumulative = get(fieldStateAtomFamily(cumulativeKey));
    if (!cumulative) return;

    const all = collectAllFields(get, p.formId);

    const nextAll = produce(all, draft => {
        draft[cumulativePath].changed = true;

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

        const cumValue = draft[cumulativePath].value;
        if (Array.isArray(cumValue)) {
            draft[cumulativePath].value = [...cumValue, p.value ? p.value : ""];
        } else {
            draft[cumulativePath].value = [p.value ? p.value : ""];
        }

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

export const removeValueFromMultipleActionAtom = atom(null, (get, set, p: FieldActionBase & { schemaPath: FieldPath; userId?: string }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;

    const all = collectAllFields(get, p.formId);
    const parentPath = p.fieldPath.slice(0, -1).join(".");
    const pathStr = p.fieldPath.join(".");

    const nextAll = produce(all, draft => {
        if (draft[parentPath]) draft[parentPath].changed = true;
        if (draft[pathStr]) draft[pathStr].changed = true;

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

        const cumulative = draft[parentPath];
        if (cumulative) {
            if (Array.isArray(cumulative.value)) {
                cumulative.value = cumulative.value.filter((_item, index) => index !== removedIndex);
            } else {
                cumulative.value = [];
            }
            const editUser = p.userId ?? meta.user._hid;
            const idx = cumulative.edits.findIndex(e => e.userId === editUser);
            if (idx >= 0) cumulative.edits.splice(idx, 1);
            cumulative.edits.push({ userId: editUser });
        }
    });

    // Update path registry: remove deleted paths, keep remaining (re-indexed)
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
    if (meta.collaborationId) {
        presenceToCollaborator(get, set, p.formId, editUser);
    }
});

// ── Collaboration / presence ──────────────────────────────────────────

export const setPresenceActionAtom = atom(null, (get, set, p: { formId: FormId; users: IFormState["presence"] }) => {
    const curr = get(presenceAtom)[p.formId] ?? [];
    const next = p.users ?? [];

    const sameLength = curr.length === next.length;
    let sameUsers = sameLength;
    if (sameUsers) {
        const currIds = new Set(curr.map((e) => e.user?._hid?.toString()));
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

export const setCollaboratorsActionAtom = atom(null, (get, set, p: { formId: FormId; users: IFormState["collaborators"] }) => {
    const curr = get(collaboratorsAtom)[p.formId] ?? [];
    if (_.isEqual(curr, p.users)) return;
    set(collaboratorsAtom, { ...get(collaboratorsAtom), [p.formId]: p.users });
});

export const setRenderedFieldsActionAtom = atom(null, (get, set, p: { formId: FormId; renderedFields: IFormState["renderedFields"]; collaborators: IFormState["collaborators"] }) => {
    const meta = get(formMetaAtom)[p.formId];
    if (!meta) return;

    if (p.renderedFields) {
        const oldPaths = get(fieldPathsAtom)[p.formId] ?? [];
        const incomingPaths = Object.keys(p.renderedFields);
        const localEditAt = get(localEditAtAtom);
        const now = Date.now();

        // For each incoming field, compare and update only if different. The
        // snapshot is at least one round trip old: while the local user is
        // typing in a field it must never rewind what was typed since.
        for (const fieldName of incomingPaths) {
            const key = fieldKey(p.formId, fieldName);
            const prev = get(fieldStateAtomFamily(key));
            let next = p.renderedFields[fieldName];

            // The guard reads LOCAL knowledge only — our own focus as the store
            // holds it, and the time of our last write. The incoming snapshot is
            // not trusted for it: after a resync (sync-2) the server copy may
            // lack our focus entry (its patch was still in flight and got
            // dropped), and a guard keyed on the snapshot would switch off for
            // the rest of the session — every echo then overwrote the typed
            // text, one surviving character per round trip.
            const ownFocus = !!prev?.focus?.some(f => f.userId === meta.user._hid);
            const recentlyEdited = (localEditAt[key] ?? 0) > now - LOCAL_EDIT_GRACE_MS;
            if (prev && next && (ownFocus || recentlyEdited)) {
                next = { ...next, value: prev.value };
            }
            // A remote snapshot never removes our own focus marker: only a DOM
            // blur does (setFocusActionAtom), and it is what re-arms the guard.
            if (prev && next && ownFocus && !next.focus?.some(f => f.userId === meta.user._hid)) {
                next = { ...next, focus: [...(next.focus ?? []), { userId: meta.user._hid }] };
            }

            // A stale incoming snapshot may miss a field's value — e.g. a derived
            // field (machine name) written a tick after the edit that triggered
            // the patch, so the patch captured it as undefined. Never let an
            // undefined incoming value wipe a defined local one; a real clear is
            // "" / null, never undefined.
            if (prev && next && next.value === undefined && prev.value !== undefined) {
                next = { ...next, value: prev.value };
            }

            // Skip if content is deep-equal. Check happens AFTER the overrides so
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

// ── Seed / Cleanup (used by FormProvider) ─────────────────────────────

export const seedFormActionAtom = atom(null, (_get, set, p: { formId: FormId; meta: IFormMeta; fields: Record<string, IFormFieldState> }) => {
    set(formMetaAtom, (prev) => ({ ...prev, [p.formId]: p.meta }));
    set(fieldPathsAtom, (prev) => ({ ...prev, [p.formId]: Object.keys(p.fields) }));
    // Initialize collaborators / presence only on first seed — preserve live socket data on re-seed.
    set(collaboratorsAtom, (prev) => prev[p.formId] !== undefined ? prev : { ...prev, [p.formId]: [] });
    set(presenceAtom, (prev) => prev[p.formId] !== undefined ? prev : { ...prev, [p.formId]: [] });
    for (const [path, state] of Object.entries(p.fields)) {
        set(fieldStateAtomFamily(fieldKey(p.formId, path)), state);
    }
});

export const cleanupFormActionAtom = atom(null, (_get, set, p: { formId: FormId }) => {
    set(fieldPathsAtom, (prev) => {
        const paths = prev[p.formId] ?? [];
        for (const path of paths) {
            fieldStateAtomFamily.remove(fieldKey(p.formId, path));
        }
        set(localEditAtAtom, (edits) => {
            const rest = { ...edits };
            for (const path of paths) delete rest[fieldKey(p.formId, path)];
            return rest;
        });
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
