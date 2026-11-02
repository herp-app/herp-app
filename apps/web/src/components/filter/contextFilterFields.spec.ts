import { describe, it, expect } from 'vitest';
import { buildContextFilterValues, getContextFilterFields, isContextFilterField } from './contextFilterFields';

/**
 * @file Unit tests of the context pseudo fields for visibility conditions: the `ctx_presentation`
 * block (an enumeration read | edit | create with $eq / $ne / $in, grouped under "Context") and the
 * runtime values, which carry the host's presentation mode only when one is passed.
 */

type Block = { fieldType?: string; label?: string; name?: string; fields?: Record<string, Record<string, unknown>> };

const blockOf = (name: string): Block => (getContextFilterFields() as unknown as Record<string, Block>)[name];

describe('getContextFilterFields: ctx_presentation', () => {
    it('is a block grouped under Context with the operators $eq, $ne and $in', () => {
        const block = blockOf('ctx_presentation');
        expect(block.fieldType).toBe('block');
        expect(block.name).toBe('ctx_presentation');
        expect(block.label).toBe('Context - Presentation');
        expect(Object.keys(block.fields ?? {})).toEqual(['$eq', '$ne', '$in']);
        expect(isContextFilterField('ctx_presentation')).toBe(true);
    });

    it('offers the presentation modes as an enumeration, wrapped in a multiple for $in', () => {
        const fields = blockOf('ctx_presentation').fields ?? {};
        const items = { read: 'Read', edit: 'Edit', create: 'Create' };
        expect(fields.$eq).toMatchObject({ fieldType: 'enumeration', name: 'eq', items });
        expect(fields.$ne).toMatchObject({ fieldType: 'enumeration', name: 'ne', items });
        expect(fields.$in).toMatchObject({ fieldType: 'multiple', name: 'in', items: { fieldType: 'enumeration', items } });
    });

    it('keeps the existing context fields', () => {
        expect(Object.keys(getContextFilterFields())).toEqual([
            'ctx_currentUser', 'ctx_currentRoles', 'ctx_currentHour', 'ctx_currentWeekday', 'ctx_now', 'ctx_today', 'ctx_presentation',
        ]);
    });
});

describe('buildContextFilterValues', () => {
    const user = { _hid: 'Content__system__users.6a1f00000000000000000001', roles: ['Content__system__roles.6a1f00000000000000000002'] };

    it('carries the presentation mode passed by the host', () => {
        const values = buildContextFilterValues(user, { presentation: 'read' }) as unknown as Record<string, unknown>;
        expect(values.ctx_presentation).toBe('read');
        expect(values.ctx_currentUser).toBe(user._hid);
        expect(values.ctx_currentRoles).toEqual(user.roles);
    });

    it('leaves the presentation unset without a host mode', () => {
        expect((buildContextFilterValues(user) as unknown as Record<string, unknown>).ctx_presentation).toBeUndefined();
        expect((buildContextFilterValues(undefined, {}) as unknown as Record<string, unknown>).ctx_presentation).toBeUndefined();
    });
});
