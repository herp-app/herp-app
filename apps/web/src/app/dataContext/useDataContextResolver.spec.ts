import type { IDataContextState, IValues } from 'herp-types';
import { ContextExpressionError, resolveContextDetailed } from './useDataContextResolver';

/**
 * @file Unit tests of resolveContextDetailed: the shared context lookup, the leaf paths that fell
 * back, the unresolved expressions (a pill without a value and only its diagnostic placeholder)
 * and the `error:` pills whose fallback fired.
 */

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

describe('resolveContextDetailed unresolved expressions', () => {
    const debug = (key: string, path: string): string => `{{context(${key}:${path};defaultValue:Could not resolve ${key}:${path} )}}`;
    const run = (values: Record<string, unknown>) =>
        resolveContextDetailed({ _hid: '', ...values } as unknown as IValues, ctx);

    it('reports a pill without a value whose fallback is the diagnostic placeholder', () => {
        const out = run({ fields: { createdBy: { $eq: debug('currentUser', '/currentUser') } } });
        expect(out.unresolved).toEqual([{ path: ['fields', 'createdBy', '$eq'], contextKey: 'currentUser', contextPath: '/currentUser' }]);
        // The leaf still carries the placeholder text — fine to display, never a value.
        expect((out.resolved as unknown as { fields: { createdBy: { $eq: string } } }).fields.createdBy.$eq).toBe('Could not resolve currentUser:/currentUser ');
    });

    it('reports it inside arrays and mixed text', () => {
        const out = run({ list: [debug('contentId', '/contentId')], text: `Hello ${debug('currentUser', '/realName')}!` });
        expect(out.unresolved).toEqual([
            { path: ['list', '0'], contextKey: 'contentId', contextPath: '/contentId' },
            { path: ['text'], contextKey: 'currentUser', contextPath: '/realName' },
        ]);
    });

    it('does not report a placeholder pill that resolved', () => {
        expect(run({ t: debug('contentValues', '/name') }).unresolved).toEqual([]);
    });

    it('does not report explicit fallbacks: a literal, an empty default, the empty fallback', () => {
        const out = run({
            literal: '{{context(contentValues:/missing;defaultValue:-)}}',
            emptyDefault: '{{context(contentValues:/missing;defaultValue:)}}',
            empty: '{{context(contentValues:/missing;)}}',
            none: '{{context(contentValues:/missing)}}',
        });
        expect(out.usedFallback).toBe(true);
        expect(out.unresolved).toEqual([]);
    });

    it('throws for an error fallback, as before', () => {
        expect(() => run({ t: '{{context(formValues:/order;error:Please select an order first)}}' })).toThrow('Please select an order first');
    });

    const thrown = (values: Record<string, unknown>): ContextExpressionError => {
        try {
            run(values);
        } catch (e: unknown) {
            if (e instanceof ContextExpressionError) return e;
            throw e;
        }
        throw new Error('expected a ContextExpressionError');
    };

    it('reports the context expression whose error fallback fired, with its leaf', () => {
        const error = thrown({
            name: '{{context(contentValues:/name;error:Never shown)}}',
            fields: { order: { $eq: 'Order {{context(formValues:/order;error:Please select an order first)}}' } },
        });
        expect(error.message).toBe('Please select an order first');
        expect(error.expressions).toEqual([{ path: ['fields', 'order', '$eq'], contextKey: 'formValues', contextPath: '/order' }]);
    });

    it('reports an error pill without a message all the same', () => {
        const error = thrown({ t: '{{context(formValues:/order;error:)}}' });
        expect(error.message).toBe('');
        expect(error.expressions).toEqual([{ path: ['t'], contextKey: 'formValues', contextPath: '/order' }]);
    });

    it('does not report a missing placeholder pill before the error pill as fired', () => {
        const error = thrown({ t: `${debug('currentUser', '/currentUser')} {{context(formValues:/order;error:Pick an order)}}` });
        expect(error.expressions).toEqual([{ path: ['t'], contextKey: 'formValues', contextPath: '/order' }]);
    });

    it('reports a relative path as written', () => {
        const out = resolveContextDetailed({ _hid: '', t: debug('contentValues', './missing') } as unknown as IValues, ctx, ['customer']);
        expect(out.unresolved).toEqual([{ path: ['t'], contextKey: 'contentValues', contextPath: './missing' }]);
    });
});
