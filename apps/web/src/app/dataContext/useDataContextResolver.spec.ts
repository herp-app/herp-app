import type { IDataContextState, IValues } from 'herp-types';
import { resolveContextDetailed } from './useDataContextResolver';

/**
 * resolveContextDetailed now delegates its context lookup to the shared
 * herp-context `resolveContextValue`, keeping the FE-only extras (relative
 * paths via currentPosition, array compacting) as a thin wrapper. These lock
 * that behaviour so the convergence didn't change it.
 */
const ctx: IDataContextState = {
    _hid: '',
    owner: {} as IDataContextState['owner'],
    root: false,
    data: {
        contentValues: {
            values: {
                _hid: '',
                name: 'Ada',
                tags: ['a', null, 'b'],
                empty: [],
                customer: { email: 'a@b.c' },
            } as unknown as IValues,
            schema: {} as never,
        },
    },
};

const resolve = (template: string, position?: string[]): unknown =>
    (resolveContextDetailed({ _hid: '', t: template } as unknown as IValues, ctx, position).resolved as Record<string, unknown>).t;

describe('resolveContextDetailed (delegates to shared resolveContextValue)', () => {
    it('resolves an absolute path', () => {
        expect(resolve('{{context(contentValues:/name)}}')).toBe('Ada');
    });
    it('resolves a relative path against currentPosition', () => {
        // position ['customer'] + ./email → customer.email
        expect(resolve('{{context(contentValues:./email)}}', ['customer'])).toBe('a@b.c');
    });
    it('compacts a sparse array', () => {
        expect(resolve('{{context(contentValues:/tags)}}')).toEqual(['a', 'b']);
    });
    it('treats an empty array as absent → fallback', () => {
        expect(resolve('{{context(contentValues:/empty;defaultValue:none)}}')).toBe('none');
    });
    it('is absent for a missing key → fallback', () => {
        expect(resolve('{{context(nope:/x;defaultValue:fb)}}')).toBe('fb');
    });
});

describe('resolveContextDetailed fallback paths', () => {
    it('reports the leaf paths whose pill fell back, alongside usedFallback', () => {
        const out = resolveContextDetailed(
            { _hid: '', fields: { product: { $eq: '{{context(contentValues:/missing;defaultValue:)}}' }, name: { $eq: '{{context(contentValues:/name)}}' } } } as unknown as IValues,
            ctx,
        );
        expect(out.usedFallback).toBe(true);
        expect(out.fallbackPaths).toEqual([['fields', 'product', '$eq']]);
        expect((out.resolved as Record<string, Record<string, Record<string, string>>>).fields.name.$eq).toBe('Ada');
    });
    it('reports no fallback paths when everything resolves', () => {
        const out = resolveContextDetailed({ _hid: '', t: '{{context(contentValues:/name)}}' } as unknown as IValues, ctx);
        expect(out.usedFallback).toBeUndefined();
        expect(out.fallbackPaths).toEqual([]);
    });
});
