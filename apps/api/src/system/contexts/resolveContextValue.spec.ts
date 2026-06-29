import { resolveContextValue, type ContextData } from 'herp-context';
import { resolveDetailed } from 'herp-expressions';

/**
 * The shared FE/BE context resolution (herp-context) + its use as the backend
 * resolver's `resolvePath` (the gap at resolver.ts). ContextService.buildResolverContext
 * binds exactly this: `resolvePath: (k, p) => resolveContextValue(<context data>, k, p)`.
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
