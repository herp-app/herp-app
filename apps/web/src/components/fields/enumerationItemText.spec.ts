import type { IFieldEnumeration } from 'herp-types';
import { describe, expect, it } from 'vitest';
import { enumerationItemText } from './enumerationItemText';

/**
 * @file Specs of an enumeration item's text: the label translated with its symbol as a suffix
 * (an emoji as a prefix); the symbol stays as it is, unless the caller asks for it translated too
 * (the measure units, so the menu says "Stück (Stk)" as the field does).
 */

const GERMAN: Record<string, string> = { Piece: 'Stück', pcs: 'Stk', Germany: 'Deutschland' };
const translate = (text: string) => GERMAN[text] ?? text;

const UNITS = {
    _hid: 'Field__enumeration.6afe9fd3284639ff10f01878', type: 'field', fieldType: 'enumeration', bundle: 'b',
    name: 'unit', label: 'Unit', items: { pcs: 'Piece', de: 'Germany' },
    itemsMeta: { pcs: { symbol: 'pcs' }, de: { symbol: '🇩🇪' } },
} as unknown as IFieldEnumeration;

describe('enumerationItemText', () => {
    it('translates the label and keeps the symbol as it is', () => {
        expect(enumerationItemText(UNITS, 'pcs', translate)).toBe('Stück (pcs)');
        expect(enumerationItemText(UNITS, 'de', translate)).toBe('🇩🇪 Deutschland');
    });

    it('translates the symbol too when asked', () => {
        expect(enumerationItemText(UNITS, 'pcs', translate, { translateSymbol: true })).toBe('Stück (Stk)');
    });
});
