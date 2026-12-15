import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser.js';
import { stringify } from './stringifier.js';
import { resolve } from './resolver.js';
import { indexDrawKey } from './indexScope.js';
import type { IndexExpression } from './types.js';

/**
 * @file Tests of the scope of a counter in `{{index(name;length;scope:…)}}`: the parser reads it,
 * the stringifier writes it back (an index without scope stays exactly as it was), and the
 * resolver looks a scoped value up under the expression's draw key.
 */

const SCOPED = '{{index(productSku;4;scope:record:/product.productType.code,record:/product.code)}}';

describe('index scope', () => {
    it('parses the scope paths of an index', () => {
        assert.deepEqual(parse(SCOPED), [{
            type: 'index',
            indexName: 'productSku',
            length: 4,
            scope: [
                { contextKey: 'record', path: '/product.productType.code' },
                { contextKey: 'record', path: '/product.code' },
            ],
        }]);
    });

    it('parses an index without scope exactly as before', () => {
        assert.deepEqual(parse('{{index(productSku;5)}}'), [{ type: 'index', indexName: 'productSku', length: 5 }]);
    });

    it('round-trips a format with and without scope', () => {
        const format = `{{context(record:/product.code;defaultValue:X)}}${SCOPED}-{{index(other;3)}}`;
        assert.equal(stringify(parse(format)), format);
        assert.equal(stringify(parse('A-{{index(order;8)}}')), 'A-{{index(order;8)}}');
    });

    it('trims the scope entries and leaves out an empty scope', () => {
        const [spaced] = parse('{{index(n;2;scope: record:/a , record:/b )}}') as Array<IndexExpression>;
        assert.deepEqual(spaced.scope, [{ contextKey: 'record', path: '/a' }, { contextKey: 'record', path: '/b' }]);
        const [empty] = parse('{{index(n;2;scope:)}}') as Array<IndexExpression>;
        assert.equal(empty.scope, undefined);
    });

    it('keys an index without scope by its name and a scoped one by name and scope', () => {
        const [plain, scoped] = parse(`{{index(productSku;5)}}${SCOPED}`) as Array<IndexExpression>;
        assert.equal(indexDrawKey(plain), 'productSku');
        assert.equal(indexDrawKey(scoped), 'productSku;scope:record:/product.productType.code,record:/product.code');
    });

    it('resolves a scoped index from its draw key, not from the bare name', () => {
        const [scoped] = parse(SCOPED) as Array<IndexExpression>;
        const value = resolve(`P-${SCOPED}`, { indices: { productSku: 99, [indexDrawKey(scoped)]: 7 } });
        assert.equal(value, 'P-0007');
    });

    it('resolves a scoped index without a drawn value to 0', () => {
        assert.equal(resolve(SCOPED, { indices: { productSku: 99 } }), '0000');
    });
});
