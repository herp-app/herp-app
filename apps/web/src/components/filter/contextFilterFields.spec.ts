import { describe, it, expect } from 'vitest';
import { buildContextFilterValues, getContextFilterFields, isContextFilterField } from './contextFilterFields';

/**
 * @file Unit tests of the context pseudo fields for visibility conditions: the `ctx_presentation`
 * block (an enumeration read | edit | create with $eq / $ne / $in), the `ctx_device` block (mobile |
 * desktop with $eq / $ne) and the `ctx_pageArea` block (placed | inline with $eq / $ne / $exists),
 * all grouped under "Context"; and the runtime values, which carry the host's presentation mode,
 * the device and the page-area placement only when they are passed.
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
            'ctx_device', 'ctx_pageArea',
        ]);
    });
});

describe('getContextFilterFields: ctx_device', () => {
    it('is a block grouped under Context with the operators $eq and $ne', () => {
        const block = blockOf('ctx_device');
        expect(block.fieldType).toBe('block');
        expect(block.name).toBe('ctx_device');
        expect(block.label).toBe('Context - Device');
        expect(Object.keys(block.fields ?? {})).toEqual(['$eq', '$ne']);
        expect(isContextFilterField('ctx_device')).toBe(true);
    });

    it('offers phone app and desktop as an enumeration', () => {
        const fields = blockOf('ctx_device').fields ?? {};
        const items = { mobile: 'Phone app', desktop: 'Desktop / browser' };
        expect(fields.$eq).toMatchObject({ fieldType: 'enumeration', name: 'eq', items });
        expect(fields.$ne).toMatchObject({ fieldType: 'enumeration', name: 'ne', items });
    });
});

describe('getContextFilterFields: ctx_pageArea', () => {
    it('is a block grouped under Context with the operators $eq, $ne and $exists', () => {
        const block = blockOf('ctx_pageArea');
        expect(block.fieldType).toBe('block');
        expect(block.name).toBe('ctx_pageArea');
        expect(block.label).toBe('Context - Page area');
        expect(Object.keys(block.fields ?? {})).toEqual(['$eq', '$ne', '$exists']);
        expect(isContextFilterField('ctx_pageArea')).toBe(true);
    });

    it('offers placed and inline as an enumeration, and $exists as a boolean', () => {
        const fields = blockOf('ctx_pageArea').fields ?? {};
        const items = { placed: 'At its page position', inline: 'Inline (no page position)' };
        expect(fields.$eq).toMatchObject({ fieldType: 'enumeration', name: 'eq', items });
        expect(fields.$ne).toMatchObject({ fieldType: 'enumeration', name: 'ne', items });
        expect(fields.$exists).toMatchObject({ fieldType: 'boolean', name: 'exists' });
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

    it('carries the device and the page-area placement passed in', () => {
        const values = buildContextFilterValues(user, { device: 'mobile', pageArea: 'inline' }) as unknown as Record<string, unknown>;
        expect(values.ctx_device).toBe('mobile');
        expect(values.ctx_pageArea).toBe('inline');
    });

    it('leaves the device and the page-area placement unset when none is passed', () => {
        const values = buildContextFilterValues(user, { presentation: 'read' }) as unknown as Record<string, unknown>;
        expect(values.ctx_device).toBeUndefined();
        expect(values.ctx_pageArea).toBeUndefined();
    });
});
