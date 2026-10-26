import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, resolveExpression } from './resolver.js';

/**
 * @file Tests of the expression resolver: `generate`, ISO week formatting of `date` and counter
 * values handed in through `indices`.
 */

/** The alphabet the core generates api-key secrets from. */
const KEY_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ123456789$%&/?!';

describe('generate', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('draws the requested number of characters from the alphabet', () => {
    const value = resolve(`{{generate(32;${KEY_ALPHABET})}}`, {});
    assert.equal(typeof value, 'string');
    assert.equal(String(value).length, 32);
    for (const character of String(value)) {
      assert.ok(KEY_ALPHABET.includes(character), character);
    }
  });

  it('never asks Math.random', () => {
    mock.method(Math, 'random', () => {
      throw new Error('Math.random is no source for secrets');
    });
    assert.equal(String(resolveExpression({ type: 'generate', length: 64, characters: 'ab' }, {})).length, 64);
  });

  it('draws again instead of letting the top of the range favour the first characters', () => {
    // 2^32 leaves a remainder of 1 when divided by 3, so the draw 2^32 - 1 has no fair character.
    const queued = [2 ** 32 - 1, 0, 4, 2];
    mock.method(globalThis.crypto, 'getRandomValues', (array: Uint32Array) => {
      for (let index = 0; index < array.length; index++) {
        array[index] = queued.shift() ?? 0;
      }
      return array;
    });
    assert.equal(resolveExpression({ type: 'generate', length: 3, characters: 'abc' }, {}), 'abc');
  });

  it('fills lengths beyond one Web Crypto call', () => {
    const value = String(resolveExpression({ type: 'generate', length: 40_000, characters: KEY_ALPHABET }, {}));
    assert.equal(value.length, 40_000);
    assert.equal(new Set(value).size, KEY_ALPHABET.length);
  });

  it('is empty without characters or length', () => {
    assert.equal(resolveExpression({ type: 'generate', length: 12, characters: '' }, {}), '');
    assert.equal(resolveExpression({ type: 'generate', length: 0, characters: 'abc' }, {}), '');
    assert.equal(resolve('{{generate(;abc)}}', {}), '');
  });
});

describe('date weeks', () => {
  /** Resolves a serial-like week prefix for a local date at noon. */
  const weekPrefix = (isoDay: string) => resolve('{{date(YY)}}{{date(ww)}}', { currentDate: new Date(`${isoDay}T12:00:00`) });

  it('counts ISO weeks starting on Monday', () => {
    assert.equal(weekPrefix('2026-10-25'), '2643'); // Sunday still belongs to the previous week
    assert.equal(weekPrefix('2026-10-26'), '2644'); // Monday starts the next one
  });

  it('never repeats a week prefix across the year boundary', () => {
    assert.equal(weekPrefix('2026-01-02'), '2601');
    assert.equal(weekPrefix('2026-12-28'), '2653');
    assert.equal(weekPrefix('2027-01-03'), '2653');
    assert.equal(weekPrefix('2027-01-04'), '2701');
  });
});

describe('index', () => {
  it('formats the value handed in through indices, padded to the length', () => {
    assert.equal(resolve('A-{{index(inquiryNumber;3)}}', { indices: { inquiryNumber: 7 } }), 'A-007');
  });

  it('resolves to 0 without a value instead of drawing one', () => {
    assert.equal(resolve('{{index(inquiryNumber;3)}}', {}), '000');
  });
});
