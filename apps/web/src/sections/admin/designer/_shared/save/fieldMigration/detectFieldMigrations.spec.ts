import type { IField } from 'herp-types';
import { detectFieldMigrations } from './detectFieldMigrations';

/**
 * @file Spec of the data migrations a designer's field change asks for, a default for the records
 * of a fresh field included.
 */

const field = (over: Record<string, unknown>): IField =>
    ({ _hid: 'Field__string.aaaaaaaaaaaaaaaaaaaaaaaa', type: 'field', bundle: 'B', name: 'f', fieldType: 'string', ...over } as unknown as IField);

const ctx = { entity: 'product', fieldHid: 'Field__string.aaaaaaaaaaaaaaaaaaaaaaaa' };
const base = { _fieldHid: ctx.fieldHid, entity: 'product' };

describe('detectFieldMigrations', () => {

    // A new optional field leaves every record valid — there is nothing to fill.
    it('returns nothing for a fresh optional field', () => {
        expect(detectFieldMigrations(undefined, field({ optional: true }), ctx)).toEqual([]);
    });


    // Only a create fills a default, so the records that exist get it only through the migration.
    it('asks about a fresh optional field with a default, offering the default', () => {
        expect(detectFieldMigrations(undefined, field({ name: 'enabled', fieldType: 'boolean', optional: true, defaultValue: true }), ctx))
            .toEqual([{ ...base, kind: 'setDefault', field: 'enabled', value: true, fieldType: 'boolean', isNewField: true, optionalField: true }]);
    });


    // A new required one is the opposite: every record that already exists lacks a value it is now
    // supposed to have. Whether any record exists is the save gate's question, not this one's.
    it('asks about a fresh required field so existing records can be filled', () => {
        expect(detectFieldMigrations(undefined, field({ name: 'active', fieldType: 'boolean', defaultValue: true }), ctx))
            .toEqual([{ ...base, kind: 'setDefault', field: 'active', value: true, fieldType: 'boolean', isNewField: true }]);
    });


    // Required is the default — the field classes validate by `optional !== true` — so a field that
    // simply does not mention it counts as required.
    it('treats an absent optional as required', () => {
        expect(detectFieldMigrations(undefined, field({}), ctx)).toHaveLength(1);
    });


    // The change that makes previously valid records invalid, and the one nothing else reports.
    it('detects a field becoming required', () => {
        expect(detectFieldMigrations(field({ optional: true }), field({ optional: false }), ctx))
            .toEqual([{ ...base, kind: 'setDefault', field: 'f', value: undefined, fieldType: 'string' }]);
    });


    it('says nothing when a field becomes optional', () => {
        expect(detectFieldMigrations(field({ optional: false }), field({ optional: true }), ctx)).toEqual([]);
    });


    // Both changes ask the operator the same question, so they must not produce two rows for it.
    it('asks once when a field becomes required and gains a default at the same time', () => {
        expect(detectFieldMigrations(field({ optional: true }), field({ optional: false, defaultValue: 'x' }), ctx))
            .toEqual([{ ...base, kind: 'setDefault', field: 'f', value: 'x', fieldType: 'string' }]);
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
