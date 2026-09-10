import { describe, expect, it } from 'vitest';
import { isNestedKeyValue, stringifyKeyValueMap, stringifyKeyValueScalar, toKeyValueEntries } from './keyValueModel';

describe('keyValueModel', () => {

    it('lists the entries of a map in stored order and nothing for other shapes', () => {
        expect(toKeyValueEntries({ width: 10, height: 20 })).toEqual([['width', 10], ['height', 20]]);
        expect(toKeyValueEntries(null)).toEqual([]);
        expect(toKeyValueEntries(undefined)).toEqual([]);
        expect(toKeyValueEntries(['a'])).toEqual([]);
        expect(toKeyValueEntries('text')).toEqual([]);
    });

    it('detects values that need rows of their own', () => {
        expect(isNestedKeyValue({ exif: { iso: 100 } })).toBe(true);
        expect(isNestedKeyValue([{ key: 1 }])).toBe(true);
        expect(isNestedKeyValue({})).toBe(false);
        expect(isNestedKeyValue(['a', 'b'])).toBe(false);
        expect(isNestedKeyValue('text')).toBe(false);
        expect(isNestedKeyValue(3)).toBe(false);
    });

    it('prints scalars as text, lists joined, unset as empty and structures as JSON', () => {
        expect(stringifyKeyValueScalar('image/png')).toBe('image/png');
        expect(stringifyKeyValueScalar(42)).toBe('42');
        expect(stringifyKeyValueScalar(true)).toBe('true');
        expect(stringifyKeyValueScalar(null)).toBe('');
        expect(stringifyKeyValueScalar(undefined)).toBe('');
        expect(stringifyKeyValueScalar(['a', 1])).toBe('a, 1');
        expect(stringifyKeyValueScalar({ iso: 100 })).toBe('{"iso":100}');
        expect(stringifyKeyValueScalar([{ iso: 100 }])).toBe('[{"iso":100}]');
    });

    it('renders a whole map on one line', () => {
        expect(stringifyKeyValueMap({ width: 800, mime: 'image/png', exif: { iso: 100 } }))
            .toBe('width: 800, mime: image/png, exif: {"iso":100}');
        expect(stringifyKeyValueMap({})).toBe('');
        expect(stringifyKeyValueMap(null)).toBe('');
    });
});
