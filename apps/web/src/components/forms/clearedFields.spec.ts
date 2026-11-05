import { describe, it, expect } from 'vitest';
import type { FormFieldStates, IFormFieldState, ISchema } from 'herp-types';
import { clearedFieldPaths, withClearedFields } from './clearedFields';

/**
 * @file Spec of which emptied fields a form save sends as `null`: only fields a user edited from a
 * stored value to nothing, never a silent widget write and never a write-only field.
 */

const schema = {
    title: { type: 'field', name: 'title', fieldType: 'string', label: 'Title' },
    secret: { type: 'field', name: 'secret', fieldType: 'password', label: 'Secret' },
    address: {
        type: 'field', name: 'address', fieldType: 'document', label: 'Address',
        fields: { street: { type: 'field', name: 'street', fieldType: 'string', label: 'Street' } },
    },
} as unknown as ISchema;

function state(path: string, initialValue: unknown, value: unknown, edited: boolean, extra: Partial<IFormFieldState> = {}): IFormFieldState {
    return {
        initialValue, value, path: path.split('.'), schemaPath: path.split('.').flatMap((segment, index) => index === 0 ? [segment] : ['fields', segment]),
        edits: edited ? [{ userId: 'u' }] : [], excluded: false,
        touched: edited, changed: edited, error: null, errorShow: false, focus: [],
        ...extra,
    } as unknown as IFormFieldState;
}

describe('emptied fields of a form save', () => {

    it('sends a field the user emptied as null, nested leaves included', () => {
        const fields: FormFieldStates = {
            title: state('title', 'old', null, true),
            'address.street': state('address.street', 'Main', undefined, true),
        };

        expect(clearedFieldPaths(fields, schema)).toEqual(['title', 'address.street']);
        expect(withClearedFields({ _hid: '' }, fields, schema)).toEqual({ _hid: '', title: null, address: { street: null } });
    });

    it('leaves out a silent write, a field that was empty already, an excluded and a write-only field', () => {
        const fields: FormFieldStates = {
            title: state('title', 'old', null, false),
            'address.street': state('address.street', undefined, null, true),
            secret: state('secret', 'hash', null, true),
            excluded: state('title', 'old', null, true, { excluded: true }),
        };

        expect(clearedFieldPaths(fields, schema)).toEqual([]);
    });

    it('keeps a value the user typed again', () => {
        const fields: FormFieldStates = { title: state('title', 'old', 'new', true) };

        expect(withClearedFields({ _hid: '', title: 'new' }, fields, schema)).toEqual({ _hid: '', title: 'new' });
    });
});
