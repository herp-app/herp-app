import type { IFormFieldState, IFormState, ISchema, IUser, IValues } from 'herp-types';
import type { IFormConfiguration } from '../FormInterfaces';
import React from 'react';
import { atom } from 'jotai';
import { atomFamily } from 'jotai/utils';

/**
 * @file Jotai atoms of the form state: per-form meta, field paths, collaborators and presence,
 * one atom per field state, and the local-only bookkeeping (last local write, own focus) that
 * protects what this client is editing from late collaboration snapshots.
 */

// ── Types ─────────────────────────────────────────────────────────────

export type FormId = string;

export interface IFormMeta {
    _hid: IFormState["_hid"];
    name: IFormState["name"];
    layouts?: IFormState["layouts"];
    schema: ISchema;           // filtered to form slots
    schemaComplete: ISchema;   // full original schema
    user: IUser;
    initialValues: IValues;
    collaborationId?: string;
    formConfiguration: IFormConfiguration;
    debug: boolean;
}

// ── Atoms ─────────────────────────────────────────────────────────────

/** Per-form meta (rare changes). Keyed by formId. */
export const formMetaAtom = atom<Record<FormId, IFormMeta>>({});
formMetaAtom.debugLabel = 'Form:meta';

/** Per-form list of registered field paths. Used for iteration (VALIDATE_ALL etc.)
 *  and for cleanup on unmount. */
export const fieldPathsAtom = atom<Record<FormId, string[]>>({});
fieldPathsAtom.debugLabel = 'Form:fieldPaths';

/** Per-form collaborators (multi-user presence tracking). */
export const collaboratorsAtom = atom<Record<FormId, IFormState["collaborators"]>>({});
collaboratorsAtom.debugLabel = 'Form:collaborators';

/** Per-form presence list. */
export const presenceAtom = atom<Record<FormId, IFormState["presence"]>>({});
presenceAtom.debugLabel = 'Form:presence';

/** Compose an atomFamily key from formId + fieldPath. */
export const fieldKey = (formId: FormId, fieldPath: string): string => `${formId}::${fieldPath}`;

/** Per-field timestamp (ms) of the last LOCAL value write, keyed by `fieldKey`.
 *  Local bookkeeping only — never part of the synced field state — so a
 *  collaboration snapshot arriving late cannot overwrite what the user just
 *  typed (see setRenderedFieldsActionAtom). */
export const localEditAtAtom = atom<Record<string, number>>({});
localEditAtAtom.debugLabel = 'Form:localEditAt';

/** Per form, the field path THIS client holds focus in ("" = none). Local
 *  bookkeeping only — the synced `focus` markers name the user, and the same
 *  user on a second device carries the same id, so a marker cannot tell this
 *  client's focus from the other device's (see setRenderedFieldsActionAtom). */
export const ownFocusPathAtom = atom<Record<FormId, string>>({});
ownFocusPathAtom.debugLabel = 'Form:ownFocusPath';

/** Per-field state. Each (formId, fieldPath) gets its own atom -- keystrokes on one
 *  field only re-render consumers of THAT field. */
export const fieldStateAtomFamily = atomFamily((key: string) => {
    const a = atom<IFormFieldState | undefined>(undefined);
    a.debugLabel = `Form:field:${key}`;
    return a;
});

// ── Instance Context ──────────────────────────────────────────────────

/** Carries the active form's instance ID through the React subtree. Hooks read
 *  this to determine which form's atom slice they should subscribe to. */
export const FormInstanceContext = React.createContext<FormId | null>(null);
