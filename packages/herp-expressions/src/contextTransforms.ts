import type { ContextTransform, ContextTransformSpec } from './types.js';

/**
 * @file The value transforms of `{{context(key:path;fallback;transform)}}` — `count`,
 * `truncate:N` and `hids`: reading a written transform (the parser and the editors keep only
 * canonical ones) and applying it to a resolved value.
 */

/** `truncate:` followed by a positive integer without leading zeros. */
const TRUNCATE_PATTERN = /^truncate:([1-9]\d*)$/;

/** Share of the truncate length, counted back from the cut, in which a word boundary is
 *  preferred over a cut inside a word. */
const WORD_BOUNDARY_SHARE = 0.2;

/** Ends a truncated text; counts within the truncate length. */
const ELLIPSIS = '…';

/**
 * Decodes a written transform, or undefined when it is none the resolver knows: an unknown name,
 * or a truncate length that is missing, 0, negative, not an integer or written with leading
 * zeros.
 */
export function readContextTransform(raw: string): ContextTransformSpec | undefined {
  if (raw === 'count') return { name: 'count' };
  if (raw === 'hids') return { name: 'hids' };
  const truncate = TRUNCATE_PATTERN.exec(raw);
  if (truncate) {
    const length = Number(truncate[1]);
    if (Number.isSafeInteger(length)) return { name: 'truncate', length };
  }
  return undefined;
}

/** The canonical form of a written transform, or undefined when it is malformed (see
 *  `readContextTransform`). */
export function normalizeContextTransform(raw: string): ContextTransform | undefined {
  const spec = readContextTransform(raw);
  if (!spec) return undefined;
  return spec.name === 'truncate' ? `truncate:${spec.length}` : spec.name;
}

/** Applies a transform to a resolved value (fallback included); a malformed transform in a
 *  hand-built expression leaves the value unchanged. */
export function applyContextTransform(transform: ContextTransform, value: unknown): unknown {
  const spec = readContextTransform(transform);
  if (!spec) return value;
  switch (spec.name) {
    case 'count':
      return countOf(value);
    case 'truncate':
      return truncateValue(value, spec.length);
    case 'hids':
      return hidsOf(value);
  }
}

/**
 * `hids` lists the hids behind a value, e.g. for a `$in` filter. A list gives its entries, a map
 * (like the `fields` of an entity) its values, and a single record (an object with a non-empty
 * `_hid`) itself. Each entry counts with its hid: a non-empty string is taken as it is, a record
 * gives its `_hid`.
 * Other entries are left out. Nil, numbers, booleans and text pass through unchanged, so the text of
 * a fallback stays the fallback.
 */
function hidsOf(value: unknown): unknown {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  const ownHid = (value as Record<string, unknown>)._hid;
  // A map of values may carry an empty `_hid` (herp values do), it is no record then.
  if (typeof ownHid === 'string' && ownHid) return [ownHid];
  const entries = Array.isArray(value) ? value : Object.values(value);
  const out: string[] = [];
  for (const entry of entries) {
    const hid = hidOfEntry(entry);
    if (hid) out.push(hid);
  }
  return out;
}

/** The hid of one `hids` entry: a string as it is, a record's string `_hid`. An empty one is left
 *  out by the caller. */
function hidOfEntry(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object') {
    const hid = (entry as Record<string, unknown>)._hid;
    if (typeof hid === 'string') return hid;
  }
  return undefined;
}

/** `count` semantics mirror code: array length, string character count, object key count; nil
 *  counts as 0, other primitives via their string form (digits of a number). */
function countOf(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'string') return value.length;
  if (typeof value === 'object') return Object.keys(value).length;
  return String(value).length;
}

/** `truncate` works on text: numbers and booleans become their string form, anything else
 *  (arrays, objects, nil) passes through unchanged. */
function truncateValue(value: unknown, length: number): unknown {
  if (typeof value === 'string') return truncateText(value, length);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return truncateText(String(value), length);
  }
  return value;
}

/**
 * Collapses whitespace runs to single spaces and trims; a result longer than `length` is cut to
 * `length - 1` characters plus the ellipsis. The cut moves back to the last space when that space
 * lies within the last fifth of `length`, and never splits a surrogate pair.
 */
function truncateText(text: string, length: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= length) return collapsed;
  const budget = length - ELLIPSIS.length;
  // A space right at the budget is a boundary that keeps every character before it.
  const boundary = collapsed.lastIndexOf(' ', budget);
  if (boundary > 0 && boundary >= budget - Math.floor(length * WORD_BOUNDARY_SHARE)) {
    return collapsed.slice(0, boundary) + ELLIPSIS;
  }
  const end = isHighSurrogate(collapsed.charCodeAt(budget - 1)) ? budget - 1 : budget;
  return collapsed.slice(0, end).trimEnd() + ELLIPSIS;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
