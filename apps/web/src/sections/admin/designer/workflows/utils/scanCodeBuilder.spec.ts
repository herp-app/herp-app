import type { IField, ISchema } from 'herp-types';
import { describe, expect, it } from 'vitest';
import { SCAN_CODE_MAX_BYTES, buildScanTriggerCode, parseScanCode } from 'herp-core';
import { fieldTypeOf, toHid } from 'herp-types';
import { scanCodeDraft, scanCodeFileName, scanCodePayload, toScanCodeValue } from './scanCodeBuilder';

/**
 * @file Unit tests of the scan trigger's QR code builder core: the code text equals herp-core
 * `buildScanTriggerCode`, form values become flat payload values, and the downloads are gated on
 * a saved workflow, a valid key, valid and encodable values and the size limit.
 */

const WORKFLOW = 'Workflow.6720f0c1a2b3c4d5e6f70809';
const ORDER = 'Content__orders__order.6720f0c1a2b3c4d5e6f7080a';

function field(name: string, fieldType: string, extra: Partial<IField> = {}): IField {
    return { _hid: toHid(fieldTypeOf(fieldType), name), type: 'field', bundle: 'B', fieldType, name, label: name, ...extra } as IField;
}

const SCHEMA: ISchema = {
    order: field('order', 'reference'),
    station: field('station', 'string', { optional: true }),
    count: field('count', 'number', { optional: true }),
};

const SAVED = { workflowHid: WORKFLOW, unsaved: false, triggerKey: 'pick', fieldErrors: 0 };

describe('scanCodeDraft', () => {
    it('writes exactly the buildScanTriggerCode text and allows the download', () => {
        const draft = scanCodeDraft({ ...SAVED, schema: SCHEMA, values: { count: 3, order: { _hid: ORDER, label: 'A-1' } } });
        const expected = buildScanTriggerCode({ workflow: WORKFLOW, key: 'pick', data: { order: ORDER, count: 3 } });
        expect(draft.text).toBe(expected);
        expect(draft.bytes).toBe(new TextEncoder().encode(expected).length);
        expect(draft.problems).toEqual([]);
        expect(draft.downloadable).toBe(true);
        // The phone reads the same code back.
        expect(parseScanCode(draft.text)).toEqual({ workflow: WORKFLOW, key: 'pick', data: { order: ORDER, count: 3 } });
    });

    it('writes a code without payload for a trigger without payload fields', () => {
        const draft = scanCodeDraft({ ...SAVED, schema: {}, values: {} });
        expect(draft.text).toBe(buildScanTriggerCode({ workflow: WORKFLOW, key: 'pick', data: {} }));
        expect(draft.downloadable).toBe(true);
    });

    it('builds nothing until the workflow is saved without pending changes', () => {
        for (const input of [{ workflowHid: undefined, unsaved: false }, { workflowHid: WORKFLOW, unsaved: true }]) {
            const draft = scanCodeDraft({ ...SAVED, ...input, schema: {}, values: {} });
            expect(draft.saveFirst).toBe(true);
            expect(draft.text).toBeUndefined();
            expect(draft.downloadable).toBe(false);
        }
    });

    it('refuses an invalid key', () => {
        const draft = scanCodeDraft({ ...SAVED, triggerKey: 'no spaces', schema: {}, values: {} });
        expect(draft.text).toBeUndefined();
        expect(draft.downloadable).toBe(false);
        expect(draft.problems).toEqual(['The scan trigger needs a valid key']);
    });

    it('previews but does not download while a required value is missing or a field is invalid', () => {
        const missing = scanCodeDraft({ ...SAVED, schema: SCHEMA, values: { station: 'A' } });
        expect(missing.text).toBe(buildScanTriggerCode({ workflow: WORKFLOW, key: 'pick', data: { station: 'A' } }));
        expect(missing.problems).toEqual(['"order" is required']);
        expect(missing.downloadable).toBe(false);

        const invalid = scanCodeDraft({ ...SAVED, fieldErrors: 1, schema: SCHEMA, values: { order: ORDER } });
        expect(invalid.problems).toEqual(['Fix the marked fields']);
        expect(invalid.downloadable).toBe(false);
    });

    it('blocks a code over the size limit', () => {
        const draft = scanCodeDraft({ ...SAVED, schema: SCHEMA, values: { order: ORDER, station: 'x'.repeat(SCAN_CODE_MAX_BYTES) } });
        expect(draft.text).toBeUndefined();
        expect(draft.downloadable).toBe(false);
        expect(draft.problems[0]).toMatch(/bytes exceed the limit of 1024/);
    });
});

describe('scanCodePayload / toScanCodeValue', () => {
    it('keeps schema order, drops empty and unknown values', () => {
        const { data, problems } = scanCodePayload(SCHEMA, { extra: 'x', station: '', count: 0, order: ORDER });
        expect(data).toEqual({ order: ORDER, count: 0 });
        expect(Object.keys(data)).toEqual(['order', 'count']);
        expect(problems).toEqual([]);
    });

    it('turns dates into ISO text and picked records into hids', () => {
        expect(toScanCodeValue(new Date('2026-10-19T08:00:00.000Z'))).toBe('2026-10-19T08:00:00.000Z');
        expect(toScanCodeValue([{ _hid: ORDER }, 'Content__a__b.1'])).toEqual([ORDER, 'Content__a__b.1']);
        expect(toScanCodeValue(false)).toBe(false);
        expect(toScanCodeValue([new Date('2026-10-19T08:00:00.000Z'), '2026-10-20'])).toEqual(['2026-10-19T08:00:00.000Z', '2026-10-20']);
        expect(toScanCodeValue([new Date(Number.NaN)])).toBeUndefined();
    });

    it('names values a code cannot carry', () => {
        expect(toScanCodeValue([1, 2])).toBeUndefined();
        expect(toScanCodeValue(Number.NaN)).toBeUndefined();
        const { problems } = scanCodePayload({ counts: field('counts', 'multiple', { label: 'Counts' }) }, { counts: [1, 2] });
        expect(problems).toEqual(['"Counts" cannot be carried in a code']);
    });
});

describe('scanCodeFileName', () => {
    it('names the file <workflow>-<key>.<ext> with safe characters', () => {
        expect(scanCodeFileName('pickOrder', 'pick', 'png')).toBe('pickOrder-pick.png');
        expect(scanCodeFileName('Pick order / v2', 'pick.v2', 'svg')).toBe('Pick-order-v2-pick.v2.svg');
        expect(scanCodeFileName(undefined, 'pick', 'png')).toBe('workflow-pick.png');
    });
});
