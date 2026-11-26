import { REFERENCE_CACHE_KEY, resolveContextValue, resolveContextValueDetailed, type ContextData } from 'herp-context';
import { resolveDetailed } from 'herp-expressions';

/**
 * @file The shared FE/BE context resolution (herp-context) + its use as the backend
 * resolver's `resolvePath` (the gap at resolver.ts). ContextService.buildResolverContext
 * binds exactly this: `resolvePath: (k, p) => resolveContextValue(<context data>, k, p)`.
 * Also the reference hop: a hid string in the middle of a path continues in the
 * reference cache entry, and the `hids` transform lists the hids behind it.
 */
const data: ContextData = {
    hostContext: { values: { _hid: '', duplicate: true, nested: { count: 5 } } },
    currentUser: { values: { _hid: 'u1', realName: 'Ada' } },
};

describe('resolveContextValue', () => {
    it('resolves an absolute path', () => {
        expect(resolveContextValue(data, 'hostContext', '/duplicate')).toBe(true);
    });
    it('strips a leading "./"', () => {
        expect(resolveContextValue(data, 'hostContext', './duplicate')).toBe(true);
    });
    it('walks a nested path', () => {
        expect(resolveContextValue(data, 'hostContext', '/nested/count')).toBe(5);
    });
    it('returns the whole values object for an empty path', () => {
        expect(resolveContextValue(data, 'currentUser', '')).toEqual({ _hid: 'u1', realName: 'Ada' });
    });
    it('is undefined for a missing key', () => {
        expect(resolveContextValue(data, 'nope', '/x')).toBeUndefined();
    });
    it('is undefined for a missing path segment', () => {
        expect(resolveContextValue(data, 'hostContext', '/nested/missing')).toBeUndefined();
    });
});

/** Hids for the reference hop specs (from herp-cli hid). */
const ENTITY_HID = 'Entity.6b0530446ace1f78f83d85f6';
const BUNDLE_HID = 'Bundle.6b05304453f60e44c3b5be54';
const DATE_FIELD_HID = 'Field__dateOnly.6b053044e1b73022b9103c58';

describe('resolveContextValue: today a string stops the walk (pinned)', () => {
    const plain: ContextData = {
        formValues: { values: { _hid: '', entity: ENTITY_HID, name: 'plan', populated: { name: 'tasks' } } },
    };

    it('is undefined when a hid string meets more segments and nothing caches it', () => {
        expect(resolveContextValue(plain, 'formValues', '/entity/fields')).toBeUndefined();
    });
    it('is undefined when a plain string meets more segments', () => {
        expect(resolveContextValue(plain, 'formValues', '/name/length')).toBeUndefined();
    });
    it('returns the hid itself when it is the last segment', () => {
        expect(resolveContextValue(plain, 'formValues', '/entity')).toBe(ENTITY_HID);
    });
    it('walks a populated object as before', () => {
        expect(resolveContextValue(plain, 'formValues', '/populated/name')).toBe('tasks');
    });
});

describe('resolveContextValue: a hid string continues in the reference cache', () => {
    const dateField = { _hid: DATE_FIELD_HID, name: 'due', fieldType: 'dateOnly' };
    const cached: ContextData = {
        formValues: { values: { _hid: '', entity: ENTITY_HID, name: 'plan', list: [ENTITY_HID], label: 'Entity.tasks' } },
        references: {
            values: {
                [ENTITY_HID]: { _hid: ENTITY_HID, name: 'tasks', bundle: BUNDLE_HID, fields: { due: dateField } },
                [BUNDLE_HID]: { _hid: BUNDLE_HID, name: 'crm' },
                // A key that is no hid is never used for a hop.
                plan: { length: 4 },
                // Dotted like a hid, but the part after the dot is no ObjectId.
                'Entity.tasks': { name: 'not a hid' },
            },
        },
    };

    it('follows the hid into its cached record', () => {
        expect(resolveContextValue(cached, 'formValues', '/entity/fields')).toEqual({ due: dateField });
    });
    it('accepts dot notation for the hop', () => {
        expect(resolveContextValue(cached, 'formValues', '/entity.fields.due.fieldType')).toBe('dateOnly');
    });
    it('follows a hid inside a cached record again', () => {
        expect(resolveContextValue(cached, 'formValues', '/entity/bundle/name')).toBe('crm');
    });
    it('follows a hid inside a list', () => {
        expect(resolveContextValue(cached, 'formValues', '/list/0/name')).toBe('tasks');
    });
    it('still returns the hid itself when it is the last segment', () => {
        expect(resolveContextValue(cached, 'formValues', '/entity')).toBe(ENTITY_HID);
    });
    it('is undefined for a path the cached record does not have', () => {
        expect(resolveContextValue(cached, 'formValues', '/entity/missing')).toBeUndefined();
    });
    it('never hops from a string that is no hid', () => {
        expect(resolveContextValue(cached, 'formValues', '/name/length')).toBeUndefined();
        expect(resolveContextValue(cached, 'formValues', '/label/name')).toBeUndefined();
    });
    it('reads the cache under REFERENCE_CACHE_KEY', () => {
        expect(REFERENCE_CACHE_KEY).toBe('references');
    });
});

describe('resolveContextValueDetailed', () => {
    const missing: ContextData = {
        formValues: { values: { _hid: '', entity: ENTITY_HID, name: 'plan', version: 'Release.1' } },
        references: { values: {} },
    };

    it('names the hid whose record the cache misses', () => {
        expect(resolveContextValueDetailed(missing, 'formValues', '/entity/fields')).toEqual({ value: undefined, missingReference: ENTITY_HID });
    });
    it('names the hid also when there is no cache entry at all', () => {
        const noCache: ContextData = { formValues: missing.formValues };
        expect(resolveContextValueDetailed(noCache, 'formValues', '/entity/fields')).toEqual({ value: undefined, missingReference: ENTITY_HID });
    });
    it('names no hid for a plain string, a found value or a missing key', () => {
        expect(resolveContextValueDetailed(missing, 'formValues', '/name/length')).toEqual({ value: undefined });
        expect(resolveContextValueDetailed(missing, 'formValues', '/version/name')).toEqual({ value: undefined });
        expect(resolveContextValueDetailed(missing, 'formValues', '/entity')).toEqual({ value: ENTITY_HID });
        expect(resolveContextValueDetailed(missing, 'nope', '/entity/fields')).toEqual({ value: undefined });
    });
    it('names the hids it read from the cache, so a loader can keep them fresh', () => {
        const cached: ContextData = {
            formValues: missing.formValues,
            references: { values: { [ENTITY_HID]: { _hid: ENTITY_HID, version: 'Release.6b0530446ace1f78f83d85f7' } } },
        };
        expect(resolveContextValueDetailed(cached, 'formValues', '/entity/version')).toStrictEqual({
            value: 'Release.6b0530446ace1f78f83d85f7', followedReferences: [ENTITY_HID],
        });
        // The second hop misses: the first hid is still named as read.
        expect(resolveContextValueDetailed(cached, 'formValues', '/entity/version/name')).toStrictEqual({
            value: undefined, missingReference: 'Release.6b0530446ace1f78f83d85f7', followedReferences: [ENTITY_HID],
        });
        // A path that ends on the hid reads nothing from the cache.
        expect(resolveContextValueDetailed(cached, 'formValues', '/entity')).toStrictEqual({ value: ENTITY_HID });
    });
});

describe('{{context(...;hids)}} lists the hids behind a reference', () => {
    const fieldA = { _hid: DATE_FIELD_HID, name: 'due', fieldType: 'dateOnly' };
    const withCache: ContextData = {
        formValues: { values: { _hid: '', entity: ENTITY_HID } },
        references: { values: { [ENTITY_HID]: { _hid: ENTITY_HID, fields: { due: fieldA, title: 'Field__string.6b053044d42d0b407e89f7d8' } } } },
    };
    const ctx = { resolvePath: (k: string, p: string): unknown => resolveContextValue(withCache, k, p) };

    it('gives the field hids of the referenced entity as an array', () => {
        expect(resolveDetailed('{{context(formValues:/entity/fields;;hids)}}', ctx).value).toEqual([DATE_FIELD_HID, 'Field__string.6b053044d42d0b407e89f7d8']);
    });
    it('keeps the placeholder fallback while the record is not cached', () => {
        const empty = { resolvePath: (k: string, p: string): unknown => resolveContextValue({ formValues: withCache.formValues }, k, p) };
        const result = resolveDetailed('{{context(formValues:/entity/fields;defaultValue:Could not resolve formValues:/entity/fields;hids)}}', empty);
        expect(result.value).toBe('Could not resolve formValues:/entity/fields');
        expect(result.usedFallback).toBe(true);
    });
});

describe('{{context(...)}} resolves through resolveContextValue', () => {
    const ctx = { resolvePath: (k: string, p: string): unknown => resolveContextValue(data, k, p) };

    it('preserves the raw typed value for a single expression', () => {
        // boolean true, not the string "true" — so `$eq true` matches downstream.
        expect(resolveDetailed('{{context(hostContext:/duplicate)}}', ctx).value).toBe(true);
    });
    it('uses the fallback when the value is absent', () => {
        const result = resolveDetailed('{{context(hostContext:/missing;defaultValue:nope)}}', ctx);
        expect(result.value).toBe('nope');
        expect(result.usedFallback).toBe(true);
    });
});
