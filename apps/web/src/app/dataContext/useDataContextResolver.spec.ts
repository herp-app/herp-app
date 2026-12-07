import type { IDataContextState, IValues } from 'herp-types';
import { ContextExpressionError, resolveContextDetailed } from './useDataContextResolver';

/**
 * @file Unit tests of resolveContextDetailed: the shared context lookup, the leaf paths that fell
 * back, the unresolved expressions (a pill without a value and only its diagnostic placeholder)
 * and the `error:` pills whose fallback fired. Also the reference hop: a path that follows a hid
 * reads the reference cache entry and names the hids it misses.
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

describe('resolveContextDetailed follows a reference through the reference cache', () => {
    const ENTITY = 'Entity.6b0530446ace1f78f83d85f6';
    const DUE = 'Field__dateOnly.6b053044e1b73022b9103c58';
    const START = 'Field__date.6b053044d42d0b407e89f7d8';
    const fieldsOf = { due: { _hid: DUE, fieldType: 'dateOnly' }, start: { _hid: START, fieldType: 'date' } };
    const contextWith = (references?: Record<string, unknown>): IDataContextState => ({
        _hid: '',
        owner: {} as IDataContextState['owner'],
        root: false,
        data: {
            formValues: { values: { _hid: '', entity: ENTITY, title: 'Plan' } as unknown as IValues, schema: {} as never },
            ...(references ? { references: { values: references as unknown as IValues, schema: {} as never } } : {}),
        },
    });
    const filter = {
        _hid: '',
        fields: {
            _hid: { $in: '{{context(formValues:/entity/fields;defaultValue:Could not resolve formValues:/entity/fields ;hids)}}' },
            fieldType: { $in: ['dateOnly', 'date'] },
        },
    } as unknown as IValues;

    it('gives the field hids of the entity in formValues for a $in filter', () => {
        const out = resolveContextDetailed(filter, contextWith({ [ENTITY]: { _hid: ENTITY, fields: fieldsOf } }));
        expect(out.resolved).toEqual({ _hid: '', fields: { _hid: { $in: [DUE, START] }, fieldType: { $in: ['dateOnly', 'date'] } } });
        expect(out.unresolved).toEqual([]);
        expect(out.missingReferences).toBeUndefined();
        // The hid it read from the cache, so the loader keeps that record fresh.
        expect(out.followedReferences).toEqual([ENTITY]);
    });

    it('names no read hid while the record is not cached or the path never meets a hid', () => {
        expect(resolveContextDetailed(filter, contextWith()).followedReferences).toBeUndefined();
        const plain = resolveContextDetailed({ _hid: '', t: '{{context(formValues:/title)}}' } as unknown as IValues, contextWith({}));
        expect(plain.followedReferences).toBeUndefined();
    });

    it('names the read hid also when an error pill stops the resolving later', () => {
        try {
            resolveContextDetailed({ _hid: '', t: '{{context(formValues:/entity/label;error:Pick an entity)}}' } as unknown as IValues, contextWith({ [ENTITY]: { _hid: ENTITY } }));
        } catch (e: unknown) {
            expect(e).toBeInstanceOf(ContextExpressionError);
            expect((e as ContextExpressionError).followedReferences).toEqual([ENTITY]);
            return;
        }
        throw new Error('expected a ContextExpressionError');
    });

    it('follows a sibling hid from the position of a reference field (`./../entity`)', () => {
        const nested = contextWith({ [ENTITY]: { _hid: ENTITY, fields: fieldsOf } });
        nested.data.formValues.values = { _hid: '', capacities: [{ limit: { fromEntity: { entity: ENTITY } } }] } as unknown as IValues;
        const position = ['capacities', '0', 'limit', 'fromEntity', 'dateField'];
        const out = resolveContextDetailed({ _hid: '', t: '{{context(formValues:./../entity/fields;;hids)}}' } as unknown as IValues, nested, position);
        expect((out.resolved as Record<string, unknown>).t).toEqual([DUE, START]);
    });

    it('waits like a pill without a value and names the hid to load while the record is not cached', () => {
        const out = resolveContextDetailed(filter, contextWith());
        expect(out.unresolved).toEqual([{ path: ['fields', '_hid', '$in'], contextKey: 'formValues', contextPath: '/entity/fields' }]);
        expect(out.missingReferences).toEqual([ENTITY]);
    });

    it('names each missing hid once and none for a plain string', () => {
        const out = resolveContextDetailed({
            _hid: '',
            a: '{{context(formValues:/entity/label)}}',
            b: '{{context(formValues:/entity/name)}}',
            c: '{{context(formValues:/title/length)}}',
        } as unknown as IValues, contextWith({}));
        expect(out.missingReferences).toEqual([ENTITY]);
    });

    it('names the missing hid also when an error pill stops the resolving', () => {
        try {
            resolveContextDetailed({ _hid: '', t: '{{context(formValues:/entity/fields;error:Pick an entity)}}' } as unknown as IValues, contextWith());
        } catch (e: unknown) {
            expect(e).toBeInstanceOf(ContextExpressionError);
            expect((e as ContextExpressionError).missingReferences).toEqual([ENTITY]);
            // Nothing was read from the cache: no empty list either.
            expect((e as ContextExpressionError).followedReferences).toBeUndefined();
            return;
        }
        throw new Error('expected a ContextExpressionError');
    });
});

describe('resolveContextDetailed names the context keys no scope publishes', () => {
    const run = (values: Record<string, unknown>) =>
        resolveContextDetailed({ _hid: '', ...values } as unknown as IValues, ctx);

    it('names a key that is not in the data context, each once', () => {
        const out = run({
            a: '{{context(formValues:/unit;defaultValue:-)}}',
            b: '{{context(formValues:/name;defaultValue:-)}} {{context(contentValues:/name)}}',
        });
        expect(out.unpublishedKeys).toEqual(['formValues']);
    });

    it('names no key when the key is published but the value is missing', () => {
        const out = run({ t: '{{context(contentValues:/missing;defaultValue:-)}}' });
        expect(out.unpublishedKeys).toBeUndefined();
    });

    it('names the key also when an error pill of it stops the resolving', () => {
        try {
            run({ t: '{{context(formValues:/order;error:)}}' });
        } catch (e: unknown) {
            if (!(e instanceof ContextExpressionError)) throw e;
            expect(e.unpublishedKeys).toEqual(['formValues']);
            return;
        }
        throw new Error('expected a ContextExpressionError');
    });
});
