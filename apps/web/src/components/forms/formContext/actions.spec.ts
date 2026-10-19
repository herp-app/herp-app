import { describe, it, expect, beforeEach } from 'vitest';
import { createStore } from 'jotai';
import _ from 'lodash';
import { FormValidationModes } from 'herp-types';
import type { IField, IFieldDocument, IFieldMultiple, IFormFieldState, IFormState, ISchema, IUser, IValues } from 'herp-types';
import { collectAllFields } from './internalHelpers';
import { stateValueBuilder } from './validation';
import {
    formMetaAtom,
    fieldPathsAtom,
    collaboratorsAtom,
    presenceAtom,
    fieldStateAtomFamily,
    fieldKey,
    localEditAtAtom,
    type IFormMeta,
} from './atoms';
import {
    setValueActionAtom,
    setBlockActionAtom,
    setErrorActionAtom,
    removeErrorActionAtom,
    removeAllErrorsActionAtom,
    showErrorActionAtom,
    touchedActionAtom,
    validateAllActionAtom,
    setFocusActionAtom,
    setEditorsActionAtom,
    addValueToMultipleActionAtom,
    removeValueFromMultipleActionAtom,
    setPresenceActionAtom,
    setCollaboratorsActionAtom,
    setRenderedFieldsActionAtom,
    seedFormActionAtom,
    LOCAL_EDIT_GRACE_MS,
} from './actions';

/**
 * @file Specs of the form action atoms: value/block/error/focus edits, multiple items, and how
 * collaboration snapshots merge with what this client is editing — including the same user on
 * a second device, whose focus markers carry the same user id.
 */

// ── Test fixtures ─────────────────────────────────────────────────────

const FORM_ID = 'test-form';
const USER_ID = 'User.1';

const testUser: IUser = {
    _hid: USER_ID,
    realName: 'Tester',
    username: 'tester',
    email: 't@x.de',
    password: '',
    language: 'en',
    roles: [],
} as IUser;

function makeSchema(): ISchema {
    return {
        title: {
            _hid: 'Field.title',
            type: 'field',
            fieldType: 'string',
            bundle: 'Bundle.test',
            name: 'title',
            label: 'Title',
            optional: true,
        },
        amount: {
            _hid: 'Field.amount',
            type: 'field',
            fieldType: 'number',
            bundle: 'Bundle.test',
            name: 'amount',
            label: 'Amount',
            optional: true,
        },
    } as ISchema;
}

function makeMeta(schema: ISchema = makeSchema()): IFormMeta {
    return {
        _hid: 'Form.test',
        name: 'TestForm',
        layouts: undefined,
        schema,
        schemaComplete: schema,
        user: testUser,
        initialValues: { _hid: '' } as IFormState['initialValues'],
        formConfiguration: { mode: FormValidationModes.create },
        debug: false,
    };
}

function makeField(overrides: Partial<IFormFieldState> = {}): IFormFieldState {
    return {
        value: '',
        error: null,
        errorShow: false,
        touched: false,
        changed: false,
        excluded: false,
        edits: [],
        focus: [],
        schemaPath: ['title'],
        ...overrides,
    } as IFormFieldState;
}

function seedTestForm(store: ReturnType<typeof createStore>, fields: Record<string, IFormFieldState>) {
    store.set(seedFormActionAtom, {
        formId: FORM_ID,
        meta: makeMeta(),
        fields,
    });
}

function readField(store: ReturnType<typeof createStore>, path: string): IFormFieldState | undefined {
    return store.get(fieldStateAtomFamily(fieldKey(FORM_ID, path)));
}

// ── Tests ─────────────────────────────────────────────────────────────

describe('FormContext action atoms', () => {

    let store: ReturnType<typeof createStore>;

    beforeEach(() => {
        store = createStore();
    });

    describe('seedFormActionAtom', () => {
        it('writes meta + fields + paths', () => {
            seedTestForm(store, { title: makeField({ value: 'hi' }) });

            expect(store.get(formMetaAtom)[FORM_ID]).toBeDefined();
            expect(store.get(fieldPathsAtom)[FORM_ID]).toEqual(['title']);
            expect(readField(store, 'title')?.value).toBe('hi');
            expect(store.get(collaboratorsAtom)[FORM_ID]).toEqual([]);
            expect(store.get(presenceAtom)[FORM_ID]).toEqual([]);
        });
    });

    describe('setValueActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField({ value: 'old' }) }));

        it('updates value, marks changed + touched', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'new' });

            const f = readField(store, 'title');
            expect(f?.value).toBe('new');
            expect(f?.changed).toBe(true);
            expect(f?.touched).toBe(true);
        });

        it('skips when value unchanged', () => {
            const before = readField(store, 'title');
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'old' });

            // Same reference -- no atom write
            expect(readField(store, 'title')).toBe(before);
        });

        it('appends current user to edits when not silent', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'new' });

            expect(readField(store, 'title')?.edits).toEqual([{ userId: USER_ID }]);
        });

        it('skips edits when silent', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'new', silent: true });

            expect(readField(store, 'title')?.edits).toEqual([]);
        });

        it('moves existing user to end of edits when re-editing', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'a' });
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'b' });

            // Single entry, not duplicated
            expect(readField(store, 'title')?.edits).toEqual([{ userId: USER_ID }]);
        });
    });

    describe('setErrorActionAtom / removeErrorActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField() }));

        it('sets and clears error', () => {
            store.set(setErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'], error: 'required' });
            expect(readField(store, 'title')?.error).toBe('required');

            store.set(removeErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            expect(readField(store, 'title')?.error).toBe(null);
        });

        it('removeError is no-op when error already null', () => {
            const before = readField(store, 'title');
            store.set(removeErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            expect(readField(store, 'title')).toBe(before);
        });
    });

    describe('removeAllErrorsActionAtom', () => {
        it('clears errors on every field', () => {
            seedTestForm(store, {
                title: makeField({ error: 'a' }),
                amount: makeField({ error: 'b', schemaPath: ['amount'] }),
            });

            store.set(removeAllErrorsActionAtom, { formId: FORM_ID });

            expect(readField(store, 'title')?.error).toBe(null);
            expect(readField(store, 'amount')?.error).toBe(null);
        });
    });

    describe('showErrorActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField() }));

        it('flips errorShow to true', () => {
            store.set(showErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            expect(readField(store, 'title')?.errorShow).toBe(true);
        });

        it('is no-op when already shown', () => {
            store.set(showErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            const after = readField(store, 'title');
            store.set(showErrorActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            expect(readField(store, 'title')).toBe(after);
        });
    });

    describe('touchedActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField() }));

        it('marks touched + errorShow true', () => {
            store.set(touchedActionAtom, { formId: FORM_ID, fieldPath: ['title'] });

            const f = readField(store, 'title');
            expect(f?.touched).toBe(true);
            expect(f?.errorShow).toBe(true);
        });
    });

    describe('validateAllActionAtom', () => {
        it('flips errorShow on every field', () => {
            seedTestForm(store, {
                title: makeField(),
                amount: makeField({ schemaPath: ['amount'] }),
            });

            store.set(validateAllActionAtom, { formId: FORM_ID });

            expect(readField(store, 'title')?.errorShow).toBe(true);
            expect(readField(store, 'amount')?.errorShow).toBe(true);
        });
    });

    describe('setFocusActionAtom', () => {
        beforeEach(() => {
            seedTestForm(store, {
                title: makeField(),
                amount: makeField({ schemaPath: ['amount'] }),
            });
        });

        it('adds focus to target field', () => {
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });

            expect(readField(store, 'title')?.focus).toEqual([{ userId: USER_ID }]);
        });

        it('moves focus from one field to another', () => {
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['amount'] });

            expect(readField(store, 'title')?.focus).toEqual([]);
            expect(readField(store, 'amount')?.focus).toEqual([{ userId: USER_ID }]);
        });

        it('clears focus when fieldPath is empty', () => {
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: [] });

            expect(readField(store, 'title')?.focus).toEqual([]);
        });

        it('leaves the marker of the same user on another device where it is', () => {
            seedTestForm(store, {
                title: makeField({ focus: [{ userId: USER_ID }] }),
                amount: makeField({ schemaPath: ['amount'] }),
            });

            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['amount'] });

            expect(readField(store, 'title')?.focus).toEqual([{ userId: USER_ID }]);
            expect(readField(store, 'amount')?.focus).toEqual([{ userId: USER_ID }]);
        });

        it('does not add a second marker where the same user on another device already focuses', () => {
            seedTestForm(store, { title: makeField({ focus: [{ userId: USER_ID }] }) });

            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });

            expect(readField(store, 'title')?.focus).toEqual([{ userId: USER_ID }]);
        });
    });

    describe('setEditorsActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField() }));

        it('replaces edits list', () => {
            store.set(setEditorsActionAtom, { formId: FORM_ID, fieldPath: ['title'], users: ['User.A', 'User.B'] });

            expect(readField(store, 'title')?.edits).toEqual([{ userId: 'User.A' }, { userId: 'User.B' }]);
        });

        it('is no-op when users are identical to current edits', () => {
            store.set(setEditorsActionAtom, { formId: FORM_ID, fieldPath: ['title'], users: ['User.A'] });
            const after = readField(store, 'title');
            store.set(setEditorsActionAtom, { formId: FORM_ID, fieldPath: ['title'], users: ['User.A'] });
            expect(readField(store, 'title')).toBe(after);
        });
    });

    describe('setPresenceActionAtom / setCollaboratorsActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField() }));

        it('setPresence skips when user IDs are identical', () => {
            const u1 = { user: { _hid: 'U1' } as IUser } as IFormState['presence'][number];
            store.set(setPresenceActionAtom, { formId: FORM_ID, users: [u1] });
            const after = store.get(presenceAtom)[FORM_ID];

            store.set(setPresenceActionAtom, { formId: FORM_ID, users: [{ ...u1 }] });
            expect(store.get(presenceAtom)[FORM_ID]).toBe(after);
        });

        it('setCollaborators skips on isEqual match', () => {
            const list = [{ user: { _hid: 'U1' } as IUser }] as IFormState['collaborators'];
            store.set(setCollaboratorsActionAtom, { formId: FORM_ID, users: list });
            const after = store.get(collaboratorsAtom)[FORM_ID];

            store.set(setCollaboratorsActionAtom, { formId: FORM_ID, users: [{ user: { _hid: 'U1' } as IUser }] as IFormState['collaborators'] });
            expect(store.get(collaboratorsAtom)[FORM_ID]).toBe(after);
        });
    });

    describe('addValueToMultipleActionAtom / removeValueFromMultipleActionAtom', () => {
        const multipleSchema: ISchema = {
            tags: {
                _hid: 'Field.tags',
                type: 'field',
                fieldType: 'multiple',
                bundle: 'Bundle.test',
                name: 'tags',
                label: 'Tags',
                optional: true,
                items: {
                    _hid: 'Field.tags.item',
                    type: 'field',
                    fieldType: 'string',
                    bundle: 'Bundle.test',
                    name: 'tag',
                    label: 'Tag',
                    optional: true,
                },
            } as any,
        };

        beforeEach(() => {
            store.set(seedFormActionAtom, {
                formId: FORM_ID,
                meta: makeMeta(multipleSchema),
                fields: {
                    tags: makeField({ value: ['a', 'b'], schemaPath: ['tags'] }),
                    'tags.0': makeField({ value: 'a', schemaPath: ['tags', 'items'] }),
                    'tags.1': makeField({ value: 'b', schemaPath: ['tags', 'items'] }),
                },
            });
        });

        it('addValueToMultiple appends entry + registers path', () => {
            store.set(addValueToMultipleActionAtom, {
                formId: FORM_ID,
                fieldPath: ['tags'],
                schemaPath: ['tags'],
                value: 'c',
            });

            expect(readField(store, 'tags.2')?.value).toBe('c');
            expect(readField(store, 'tags')?.value).toEqual(['a', 'b', 'c']);
            expect(store.get(fieldPathsAtom)[FORM_ID]).toContain('tags.2');
        });

        it('removeValueFromMultiple removes entry + reindexes successors', () => {
            store.set(removeValueFromMultipleActionAtom, {
                formId: FORM_ID,
                fieldPath: ['tags', '0'],
                schemaPath: ['tags'],
            });

            // tags.0 should now be the old tags.1
            expect(readField(store, 'tags.0')?.value).toBe('b');
            expect(readField(store, 'tags.1')).toBeUndefined();
            expect(readField(store, 'tags')?.value).toEqual(['b']);
            expect(store.get(fieldPathsAtom)[FORM_ID]).not.toContain('tags.1');
        });
    });

    // A widget may own a whole container and write it in one setValue (the
    // workflow dialog-button editor, filter/condition editors, …). The states
    // of the individual entries have to follow, or they win when FormAction
    // rebuilds the value object -- parents are written first, children after.
    describe('setValueActionAtom on a container field', () => {
        const buttonItem: IFieldDocument = {
            _hid: 'Field.button',
            type: 'field',
            fieldType: 'document',
            bundle: 'Bundle.test',
            name: 'button',
            label: 'Button',
            fields: {
                key: {
                    _hid: 'Field.button.key',
                    type: 'field',
                    fieldType: 'string',
                    bundle: 'Bundle.test',
                    name: 'key',
                    label: 'Key',
                } as IField,
                submit: {
                    _hid: 'Field.button.submit',
                    type: 'field',
                    fieldType: 'boolean',
                    bundle: 'Bundle.test',
                    name: 'submit',
                    label: 'Submits values',
                    optional: true,
                } as IField,
            },
        };
        const containerSchema: ISchema = {
            buttons: {
                _hid: 'Field.buttons',
                type: 'field',
                fieldType: 'multiple',
                bundle: 'Bundle.test',
                name: 'buttons',
                label: 'Buttons',
                optional: true,
                items: buttonItem,
            } as IFieldMultiple<IFieldDocument>,
        };

        const entryStates = (index: number, key: string, submit: boolean) => ({
            [`buttons.${index}`]: makeField({ value: { key, submit }, schemaPath: ['buttons', 'items'], excluded: true }),
            [`buttons.${index}.key`]: makeField({ value: key, schemaPath: ['buttons', 'items', 'fields', 'key'] }),
            [`buttons.${index}.submit`]: makeField({ value: submit, schemaPath: ['buttons', 'items', 'fields', 'submit'] }),
        });

        beforeEach(() => {
            store.set(seedFormActionAtom, {
                formId: FORM_ID,
                meta: makeMeta(containerSchema),
                fields: {
                    buttons: makeField({
                        value: [{ key: 'submit', submit: true }, { key: 'btn1', submit: true }],
                        schemaPath: ['buttons'],
                    }),
                    ...entryStates(0, 'submit', true),
                    ...entryStates(1, 'btn1', true),
                },
            });
        });

        it('rebuilds the entry states from the written value', () => {
            store.set(setValueActionAtom, {
                formId: FORM_ID,
                fieldPath: ['buttons'],
                value: [{ key: 'submit', submit: true }, { key: 'btn1', submit: false }],
            });

            expect(readField(store, 'buttons.1.submit')?.value).toBe(false);
            expect(readField(store, 'buttons.0.submit')?.value).toBe(true);
        });

        it('drops the states of a removed entry', () => {
            store.set(setValueActionAtom, {
                formId: FORM_ID,
                fieldPath: ['buttons'],
                value: [{ key: 'submit', submit: true }],
            });

            expect(readField(store, 'buttons.1')).toBeUndefined();
            expect(store.get(fieldPathsAtom)[FORM_ID]).not.toContain('buttons.1.submit');
        });

        it('registers the states of an added entry', () => {
            store.set(setValueActionAtom, {
                formId: FORM_ID,
                fieldPath: ['buttons'],
                value: [{ key: 'submit', submit: true }, { key: 'btn1', submit: true }, { key: 'btn2', submit: false }],
            });

            expect(readField(store, 'buttons.2.key')?.value).toBe('btn2');
            expect(store.get(fieldPathsAtom)[FORM_ID]).toContain('buttons.2.submit');
        });

        it('registers the states of every entry when the list was empty (a fill from a picked record)', () => {
            store.set(seedFormActionAtom, {
                formId: FORM_ID,
                meta: makeMeta(containerSchema),
                fields: {
                    buttons: makeField({ value: [], schemaPath: ['buttons'] }),
                },
            });

            store.set(setValueActionAtom, {
                formId: FORM_ID,
                fieldPath: ['buttons'],
                value: [{ key: 'submit', submit: true }, { key: 'btn1', submit: false }],
            });

            expect(readField(store, 'buttons.0.key')?.value).toBe('submit');
            expect(readField(store, 'buttons.1.submit')?.value).toBe(false);
            expect(store.get(fieldPathsAtom)[FORM_ID]).toContain('buttons.1.key');
        });

        it('keeps the container state, so the change is still reported', () => {
            store.set(setValueActionAtom, {
                formId: FORM_ID,
                fieldPath: ['buttons'],
                value: [{ key: 'submit', submit: true }, { key: 'btn1', submit: false }],
            });

            const container = readField(store, 'buttons');
            expect(container?.changed).toBe(true);
            expect(container?.touched).toBe(true);
        });

        it('leaves leaf fields untouched (nothing registered below them)', () => {
            const paths = store.get(fieldPathsAtom)[FORM_ID];
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['buttons', '1', 'submit'], value: false });

            expect(readField(store, 'buttons.1.submit')?.value).toBe(false);
            expect(store.get(fieldPathsAtom)[FORM_ID]).toEqual(paths);
        });
    });

    describe('setRenderedFieldsActionAtom', () => {
        beforeEach(() => seedTestForm(store, { title: makeField({ value: 'local' }) }));

        it('writes incoming field when content differs', () => {
            store.set(setRenderedFieldsActionAtom, {
                formId: FORM_ID,
                renderedFields: { title: makeField({ value: 'remote' }) },
                collaborators: [],
            });

            expect(readField(store, 'title')?.value).toBe('remote');
        });

        it('skips write when incoming equals current (deep)', () => {
            const before = readField(store, 'title');
            store.set(setRenderedFieldsActionAtom, {
                formId: FORM_ID,
                renderedFields: { title: makeField({ value: 'local' }) },
                collaborators: [],
            });

            expect(readField(store, 'title')).toBe(before);
        });

        it('preserves local value when same user is currently focused', () => {
            // Focus first
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            // Update value locally to "ab"
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'ab' });

            // Stale echo arrives with "a" + same focus on me
            store.set(setRenderedFieldsActionAtom, {
                formId: FORM_ID,
                renderedFields: {
                    title: makeField({
                        value: 'a',
                        focus: [{ userId: USER_ID }],
                        edits: [{ userId: USER_ID }],
                        changed: true,
                        touched: true,
                    }),
                },
                collaborators: [],
            });

            // Local value preserved
            expect(readField(store, 'title')?.value).toBe('ab');
        });
    });
    describe('setRenderedFieldsActionAtom — collaboration snapshots vs. local typing', () => {
        const OTHER = 'User.2';
        const remote = (value: unknown, focus: Array<{ userId: string }> = []) => ({
            title: makeField({ value, focus }),
        });

        beforeEach(() => seedTestForm(store, { title: makeField({ value: 'old' }) }));

        it('keeps the typed value and the own focus when the snapshot lacks the focus entry', () => {
            // The focus patch was still in flight when a sync-2 dropped it: the
            // server copy carries neither our focus nor our latest keystrokes.
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'hallo das ist ein' });

            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('hallo d'), collaborators: [] });

            const f = readField(store, 'title');
            expect(f?.value).toBe('hallo das ist ein');
            expect(f?.focus).toEqual([{ userId: USER_ID }]);
        });

        it('keeps a value written within the grace window even without focus', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'mine' });

            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('stale'), collaborators: [] });

            expect(readField(store, 'title')?.value).toBe('mine');
        });

        it('applies a remote value once the local write is older than the grace window and the field is not focused', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'mine' });
            const key = fieldKey(FORM_ID, 'title');
            store.set(localEditAtAtom, (prev) => ({ ...prev, [key]: Date.now() - LOCAL_EDIT_GRACE_MS - 1 }));

            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('theirs', [{ userId: OTHER }]), collaborators: [] });

            const f = readField(store, 'title');
            expect(f?.value).toBe('theirs');
            expect(f?.focus).toEqual([{ userId: OTHER }]);
        });

        it('a snapshot never removes the own focus marker, a blur does', () => {
            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: ['title'] });

            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('old', [{ userId: OTHER }]), collaborators: [] });
            expect(readField(store, 'title')?.focus).toEqual([{ userId: OTHER }, { userId: USER_ID }]);

            store.set(setFocusActionAtom, { formId: FORM_ID, fieldPath: [] });
            expect(readField(store, 'title')?.focus).toEqual([{ userId: OTHER }]);
        });

        it('applies the values the same user types on another device', () => {
            // The other device's focus marker carries our user id — it is not our focus.
            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('old', [{ userId: USER_ID }]), collaborators: [] });
            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('hello', [{ userId: USER_ID }]), collaborators: [] });

            expect(readField(store, 'title')?.value).toBe('hello');
        });

        it('drops the marker of the same user once the other device blurs', () => {
            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('hello', [{ userId: USER_ID }]), collaborators: [] });
            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('hello'), collaborators: [] });

            expect(readField(store, 'title')?.focus).toEqual([]);
        });

        it('does not record a local edit for a value replayed on behalf of another user', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'theirs', userId: OTHER });

            expect(store.get(localEditAtAtom)[fieldKey(FORM_ID, 'title')]).toBeUndefined();
        });

        it('keeps the local changed flag when a stale snapshot says the guarded field is unchanged', () => {
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['title'], value: 'mine' });

            store.set(setRenderedFieldsActionAtom, { formId: FORM_ID, renderedFields: remote('stale'), collaborators: [] });

            const f = readField(store, 'title');
            expect(f?.value).toBe('mine');
            expect(f?.changed).toBe(true);
            expect(f?.touched).toBe(true);
        });
    });

    describe('setRenderedFieldsActionAtom — a container written as a whole', () => {
        const priceItem: IFieldDocument = {
            _hid: 'Field.tier',
            type: 'field',
            fieldType: 'document',
            bundle: 'Bundle.test',
            name: 'tier',
            label: 'Tier',
            fields: {
                qty: { _hid: 'Field.tier.qty', type: 'field', fieldType: 'number', bundle: 'Bundle.test', name: 'qty', label: 'Qty' } as IField,
            },
        };
        const tableSchema: ISchema = {
            table: {
                _hid: 'Field.table',
                type: 'field',
                fieldType: 'document',
                bundle: 'Bundle.test',
                name: 'table',
                label: 'Table',
                optional: true,
                fields: {
                    unit: { _hid: 'Field.table.unit', type: 'field', fieldType: 'string', bundle: 'Bundle.test', name: 'unit', label: 'Unit', optional: true } as IField,
                    tiers: { _hid: 'Field.table.tiers', type: 'field', fieldType: 'multiple', bundle: 'Bundle.test', name: 'tiers', label: 'Tiers', optional: true, items: priceItem } as IFieldMultiple<IFieldDocument>,
                },
            } as IFieldDocument,
        };

        beforeEach(() => {
            store.set(seedFormActionAtom, {
                formId: FORM_ID,
                meta: makeMeta(tableSchema),
                fields: {
                    table: makeField({ value: { unit: 'piece', tiers: [] }, schemaPath: ['table'] }),
                    'table.unit': makeField({ value: 'piece', schemaPath: ['table', 'fields', 'unit'] }),
                    'table.tiers': makeField({ value: [], schemaPath: ['table', 'fields', 'tiers'] }),
                },
            });
        });

        it('a snapshot one round trip old does not rewind the children a widget wrote with the container', () => {
            // An app widget owns the document and writes it in one go (tiers arrive from a provider).
            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['table'], value: { unit: 'piece', tiers: [{ qty: 100 }, { qty: 500 }] } });
            expect(readField(store, 'table.tiers.1.qty')?.value).toBe(500);

            // The echo of the state before the write.
            store.set(setRenderedFieldsActionAtom, {
                formId: FORM_ID,
                renderedFields: {
                    table: makeField({ value: { unit: 'piece', tiers: [] }, schemaPath: ['table'] }),
                    'table.unit': makeField({ value: 'piece', schemaPath: ['table', 'fields', 'unit'] }),
                    'table.tiers': makeField({ value: [], schemaPath: ['table', 'fields', 'tiers'] }),
                },
                collaborators: [],
            });

            expect(readField(store, 'table.tiers')?.value).toEqual([{ qty: 100 }, { qty: 500 }]);
            expect(readField(store, 'table.tiers.0.qty')?.value).toBe(100);
            expect(readField(store, 'table')?.changed).toBe(true);
        });

        it('the states a widget write regenerates reach the save payload (a document state itself is excluded)', () => {
            // Seeded like the provider does, from a record without a table: the document state is
            // excluded (only leaves are saved), its children carry the defaults.
            const meta = makeMeta(tableSchema);
            store.set(seedFormActionAtom, { formId: FORM_ID, meta, fields: stateValueBuilder(tableSchema, { _hid: 'x', table: null } as unknown as IValues, meta.formConfiguration) });
            expect(readField(store, 'table')?.excluded).toBe(true);
            expect(readField(store, 'table.tiers')?.value).toEqual([]);

            store.set(setValueActionAtom, { formId: FORM_ID, fieldPath: ['table'], value: { unit: 'piece', tiers: [{ qty: 1 }] } });

            const payload: Record<string, unknown> = {};
            for (const [fieldPath, field] of Object.entries(collectAllFields(store.get, FORM_ID))) {
                if (field.value === null || field.value === undefined || field.excluded) continue;
                _.set(payload, _.toPath(fieldPath), _.cloneDeep(field.value));
            }
            expect(readField(store, 'table.tiers')?.excluded).toBe(false);
            expect(readField(store, 'table.tiers.0.qty')?.excluded).toBe(false);
            expect(payload).toEqual({ table: { unit: 'piece', tiers: [{ qty: 1 }] } });
        });
    });
});
