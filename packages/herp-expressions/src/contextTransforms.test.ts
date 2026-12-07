import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser.js';
import { stringify } from './stringifier.js';
import { resolve, resolveExpression } from './resolver.js';
import { normalizeContextTransform, readContextTransform } from './contextTransforms.js';
import type { ContextExpression, ResolverContext } from './types.js';

/**
 * @file Tests of the context transforms `count`, `truncate:N` and `hids`: parsing (malformed lengths
 * and chains are left out), round trips through the stringifier, and resolving with fallbacks.
 */

/** A context whose `record:` key resolves paths from `values`; any other key resolves to nil. */
function recordContext(values: Record<string, unknown>): ResolverContext {
  return { resolvePath: (contextKey, path) => (contextKey === 'record' ? values[path] : undefined) };
}

/** The single context expression a template parses into. */
function parseContext(template: string): ContextExpression {
  const [expression] = parse(template);
  assert.equal(expression.type, 'context');
  return expression as ContextExpression;
}

const SENTENCE = 'The quick brown fox jumps over the lazy dog';

describe('truncate', () => {
  it('leaves a short text unchanged', () => {
    assert.equal(resolve('{{context(record:/subject;;truncate:20)}}', recordContext({ '/subject': 'Order 4711' })), 'Order 4711');
  });

  it('keeps a text of exactly N characters', () => {
    assert.equal(resolve('{{context(record:/subject;;truncate:10)}}', recordContext({ '/subject': 'Order 4711' })), 'Order 4711');
  });

  it('cuts a long text and ends it with an ellipsis that counts within N', () => {
    const value = resolve('{{context(record:/body;;truncate:10)}}', recordContext({ '/body': 'Supercalifragilisticexpialidocious' }));
    assert.equal(value, 'Supercali…');
    assert.equal(String(value).length, 10);
  });

  it('collapses whitespace runs and line breaks to single spaces and trims', () => {
    const body = '  Hello\n\n  dear\tcustomer,\r\n thanks  ';
    assert.equal(resolve('{{context(record:/body;;truncate:100)}}', recordContext({ '/body': body })), 'Hello dear customer, thanks');
  });

  it('prefers the last word boundary within the last fifth of N', () => {
    // N = 18: a hard cut would leave "The quick brown f"; the space after "brown" lies within the
    // last fifth of N, so the cut moves back to it.
    assert.equal(resolve('{{context(record:/body;;truncate:18)}}', recordContext({ '/body': SENTENCE })), 'The quick brown…');
    // A space right at the cut keeps every character before it.
    assert.equal(resolve('{{context(record:/body;;truncate:20)}}', recordContext({ '/body': SENTENCE })), 'The quick brown fox…');
  });

  it('cuts inside a word when the last boundary lies before the last fifth', () => {
    const body = 'Re: Supercalifragilisticexpialidocious';
    assert.equal(resolve('{{context(record:/body;;truncate:20)}}', recordContext({ '/body': body })), 'Re: Supercalifragil…');
  });

  it('never splits a surrogate pair', () => {
    const value = resolve('{{context(record:/body;;truncate:4)}}', recordContext({ '/body': 'ab😀cdef' }));
    assert.equal(value, 'ab…');
  });

  it('turns numbers and booleans into strings first', () => {
    assert.equal(resolve('{{context(record:/amount;;truncate:4)}}', recordContext({ '/amount': 1234567 })), '123…');
    assert.equal(resolve('{{context(record:/amount;;truncate:10)}}', recordContext({ '/amount': 42 })), '42');
    assert.equal(resolve('{{context(record:/flag;;truncate:10)}}', recordContext({ '/flag': true })), 'true');
  });

  it('passes arrays and objects through unchanged', () => {
    const tags = ['a', 'b'];
    const address = { city: 'Augsburg' };
    assert.equal(resolve('{{context(record:/tags;;truncate:1)}}', recordContext({ '/tags': tags })), tags);
    assert.equal(resolve('{{context(record:/address;;truncate:1)}}', recordContext({ '/address': address })), address);
  });

  it('lets nil take the defaultValue first, then truncates it', () => {
    assert.equal(resolve('{{context(record:/missing;defaultValue:No subject given;truncate:11)}}', recordContext({})), 'No subject…');
    assert.equal(resolve('{{context(record:/missing;defaultValue:-;truncate:10)}}', recordContext({})), '-');
  });

  it('passes nil through without a defaultValue', () => {
    assert.equal(resolve('{{context(record:/missing;;truncate:10)}}', recordContext({})), undefined);
  });

  it('throws an error fallback before any transform', () => {
    assert.throws(() => resolve('{{context(record:/missing;error:Subject missing;truncate:10)}}', recordContext({})), /Subject missing/);
  });

  it('truncates inside a mixed template', () => {
    assert.equal(resolve('Mail: {{context(record:/subject;;truncate:8)}}!', recordContext({ '/subject': 'Your inquiry A-17' })), 'Mail: Your in…!');
  });

  it('round-trips through the stringifier', () => {
    const template = '{{context(record:/body;defaultValue:-;truncate:120)}}';
    assert.deepEqual(parseContext(template), {
      type: 'context', contextKey: 'record', path: '/body', fallback: 'defaultValue:-', transform: 'truncate:120',
    });
    assert.equal(stringify(parse(template)), template);
  });
});

describe('malformed transforms', () => {
  for (const written of ['truncate', 'truncate:', 'truncate:0', 'truncate:-5', 'truncate:1.5', 'truncate:abc', 'truncate:007', 'truncate:99999999999999999999', 'truncate: 5', 'Truncate:5', 'cnt']) {
    it(`leaves "${written}" out, so the value resolves untransformed`, () => {
      const template = `{{context(record:/body;;${written})}}`;
      assert.equal(parseContext(template).transform, undefined);
      assert.equal(readContextTransform(written), undefined);
      assert.equal(resolve(template, recordContext({ '/body': SENTENCE })), SENTENCE);
    });
  }

  it('rejects a chain of transforms instead of applying one of them', () => {
    assert.equal(parseContext('{{context(record:/body;;count;truncate:5)}}').transform, undefined);
    assert.equal(parseContext('{{context(record:/body;;truncate:5;count)}}').transform, undefined);
    assert.equal(resolve('{{context(record:/body;;truncate:5;count)}}', recordContext({ '/body': SENTENCE })), SENTENCE);
  });

  it('keeps canonical transforms only', () => {
    assert.equal(normalizeContextTransform('count'), 'count');
    assert.equal(normalizeContextTransform('truncate:12'), 'truncate:12');
    assert.equal(normalizeContextTransform('truncate:-12'), undefined);
  });

  it('leaves the value unchanged for a malformed transform of a hand-built expression', () => {
    const expression: ContextExpression = { type: 'context', contextKey: 'record', path: '/body', fallback: '', transform: 'truncate:-1' };
    assert.equal(resolveExpression(expression, recordContext({ '/body': SENTENCE })), SENTENCE);
  });
});

describe('count', () => {
  it('counts lists, strings and object keys; nil counts as 0', () => {
    const context = recordContext({ '/tags': ['a', 'b', 'c'], '/name': 'Anna', '/address': { city: 'Augsburg', zip: '86150' } });
    assert.equal(resolve('{{context(record:/tags;;count)}}', context), 3);
    assert.equal(resolve('{{context(record:/name;;count)}}', context), 4);
    assert.equal(resolve('{{context(record:/address;;count)}}', context), 2);
    assert.equal(resolve('{{context(record:/missing;;count)}}', context), 0);
  });
});

describe('hids', () => {
  const FIELD_A = 'Field__dateOnly.6b0530458ac2fd22889caff9';
  const FIELD_B = 'Field__date.6b053045105883d1cfbcfbf1';

  it('parses, keeps and writes back the hids transform', () => {
    assert.equal(normalizeContextTransform('hids'), 'hids');
    assert.deepEqual(readContextTransform('hids'), { name: 'hids' });
    assert.equal(parseContext('{{context(record:/fields;;hids)}}').transform, 'hids');
    assert.equal(stringify(parse('{{context(record:/fields;;hids)}}')), '{{context(record:/fields;;hids)}}');
  });

  it('lists the hids of a map of records, e.g. the fields of an entity', () => {
    const fields = { due: { _hid: FIELD_A, name: 'due' }, start: { _hid: FIELD_B, name: 'start' } };
    assert.deepEqual(resolve('{{context(record:/fields;;hids)}}', recordContext({ '/fields': fields })), [FIELD_A, FIELD_B]);
  });

  it('takes stored hid strings as they are, in a map or a list', () => {
    assert.deepEqual(resolve('{{context(record:/fields;;hids)}}', recordContext({ '/fields': { due: FIELD_A, start: FIELD_B } })), [FIELD_A, FIELD_B]);
    assert.deepEqual(resolve('{{context(record:/list;;hids)}}', recordContext({ '/list': [FIELD_A, { _hid: FIELD_B }] })), [FIELD_A, FIELD_B]);
  });

  it('gives the hid of a single record as a list of one', () => {
    assert.deepEqual(resolve('{{context(record:/one;;hids)}}', recordContext({ '/one': { _hid: FIELD_A, name: 'due', link: FIELD_B } })), [FIELD_A]);
  });

  it('reads a map with an empty _hid as a map, not as a record', () => {
    assert.deepEqual(resolve('{{context(record:/values;;hids)}}', recordContext({ '/values': { _hid: '', due: FIELD_A, start: { _hid: FIELD_B } } })), [FIELD_A, FIELD_B]);
  });

  it('leaves out entries without a hid', () => {
    const list = [FIELD_A, '', 7, null, { name: 'no hid' }, { _hid: 3 }, [FIELD_B]];
    assert.deepEqual(resolve('{{context(record:/list;;hids)}}', recordContext({ '/list': list })), [FIELD_A]);
    assert.deepEqual(resolve('{{context(record:/empty;;hids)}}', recordContext({ '/empty': {} })), []);
  });

  it('passes nil, numbers and text through, so a placeholder fallback stays a placeholder', () => {
    assert.equal(resolve('{{context(record:/missing;;hids)}}', recordContext({})), undefined);
    assert.equal(resolve('{{context(record:/n;;hids)}}', recordContext({ '/n': 5 })), 5);
    assert.equal(resolve('{{context(record:/missing;defaultValue:Could not resolve record:/missing;hids)}}', recordContext({})), 'Could not resolve record:/missing');
  });
});
