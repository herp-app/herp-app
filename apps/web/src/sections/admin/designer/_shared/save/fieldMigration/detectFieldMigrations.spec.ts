import type { IField } from 'herp-types';
import { detectFieldMigrations } from './detectFieldMigrations';

const field = (over: Record<string, unknown>): IField =>
    ({ _hid: 'Field__string.aaaaaaaaaaaaaaaaaaaaaaaa', type: 'field', bundle: 'B', name: 'f', fieldType: 'string', ...over } as unknown as IField);

const ctx = { entity: 'product', fieldHid: 'Field__string.aaaaaaaaaaaaaaaaaaaaaaaa' };
const base = { _fieldHid: ctx.fieldHid, entity: 'product' };

describe('detectFieldMigrations', () => {

    it('returns nothing for a fresh field (no baseline)', () => {
        expect(detectFieldMigrations(undefined, field({}), ctx)).toEqual([]);
    });

    it('returns nothing for an unchanged field', () => {
        expect(detectFieldMigrations(field({ name: 'x' }), field({ name: 'x' }), ctx)).toEqual([]);
    });

    it('detects a rename', () => {
        expect(detectFieldMigrations(field({ name: 'old' }), field({ name: 'new' }), ctx)).toEqual([
            { ...base, kind: 'rename', field: 'new', from: 'old', to: 'new' },
        ]);
    });

    it('detects a type change (carrying the new type for the value widget)', () => {
        expect(detectFieldMigrations(field({ fieldType: 'string' }), field({ fieldType: 'number' }), ctx)).toEqual([
            { ...base, kind: 'changeType', field: 'f', fromType: 'string', toType: 'number', fieldType: 'number' },
        ]);
    });

    it('detects a default-value change', () => {
        expect(detectFieldMigrations(field({ defaultValue: undefined }), field({ defaultValue: 5 }), ctx)).toEqual([
            { ...base, kind: 'setDefault', field: 'f', value: 5, fieldType: 'string' },
        ]);
    });

    it('detects a remove when the field is deleted', () => {
        expect(detectFieldMigrations(field({ name: 'gone' }), null, ctx)).toEqual([
            { ...base, kind: 'remove', field: 'gone' },
        ]);
    });

    it('detects combined rename + type change in one edit', () => {
        const out = detectFieldMigrations(field({ name: 'a', fieldType: 'string' }), field({ name: 'b', fieldType: 'number' }), ctx);
        expect(out.map((d) => d.kind)).toEqual(['rename', 'changeType']);
    });
});
