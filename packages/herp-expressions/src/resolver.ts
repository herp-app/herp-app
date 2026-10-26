import type { Expression, ResolverContext } from './types.js';
import { parse } from './parser.js';
import { translateText } from './translate.js';
import { format as formatDate } from 'date-fns';

/**
 * @file Resolves parsed herp-expressions (`{{context(…)}}`, `{{date(…)}}`, `{{index(…)}}`, …)
 * against a ResolverContext. Pure and synchronous: anything that needs I/O, such as drawing a
 * counter number, is done by the caller beforehand and handed in through the context.
 */

/**
 * Week semantics of `{{date(…)}}` format strings: ISO 8601 weeks (they start on Monday, week 1
 * holds the first Thursday). `ww` is the ISO week and `YY`/`YYYY` its week-numbering year, so
 * `{{date(YY)}}{{date(ww)}}` never repeats across a year boundary and matches the week period of
 * a counter. Without these options date-fns counts US weeks (Sunday start, week 1 = the week of
 * 1 January), which made 27–31 Dec 2026 format as week 01 of 2026.
 */
const DATE_FORMAT_OPTIONS = {
  weekStartsOn: 1,
  firstWeekContainsDate: 4,
  useAdditionalWeekYearTokens: true,
} as const;

/** Result of a detailed resolve call. `usedFallback` is true when at least one
 *  context/config expression in the template fell back to its defaultValue
 *  (or returned undefined because the underlying source was not present). */
export interface ResolveResult {
  value: unknown;
  usedFallback?: boolean;
}

/**
 * Resolve a template string by replacing all expressions with their values.
 * Returns a string when the template contains mixed text+expressions.
 * Returns the raw resolved value when the template is a single expression
 * (e.g. "{{context(formValues:/items;)}}" can resolve to an array).
 */
export function resolve(input: string, context: ResolverContext): unknown {
  return resolveDetailed(input, context).value;
}

/**
 * Like `resolve`, but also reports whether any fallback path was taken.
 * Useful for callers that want to delay caching/locking until a real
 * (non-fallback) resolution succeeds.
 */
export function resolveDetailed(input: string, context: ResolverContext): ResolveResult {
  const expressions = parse(input);
  return resolveExpressionsDetailed(expressions, context);
}

/**
 * Resolve an array of parsed expressions.
 * If there's a single non-text expression, returns its raw value (may be object/array).
 * If there are multiple expressions or mixed with text, returns a concatenated string.
 */
export function resolveExpressions(expressions: Expression[], context: ResolverContext): unknown {
  return resolveExpressionsDetailed(expressions, context).value;
}

/** Like `resolveExpressions`, but also reports whether any fallback path was taken. */
export function resolveExpressionsDetailed(expressions: Expression[], context: ResolverContext): ResolveResult {
  // Single expression (no surrounding text) → return raw value to preserve type
  const nonText = expressions.filter(e => e.type !== 'text');
  const textOnly = expressions.filter(e => e.type === 'text');
  const allTextEmpty = textOnly.every(e => e.type === 'text' && !e.text);

  if (nonText.length === 1 && allTextEmpty) {
    return resolveExpressionDetailed(nonText[0], context);
  }

  // Multiple expressions or mixed with text → concatenate as string
  let output = '';
  let usedFallback: boolean | undefined;
  for (const expr of expressions) {
    const resolved = resolveExpressionDetailed(expr, context);
    if (resolved.usedFallback) usedFallback = true;
    if (resolved.value !== undefined && resolved.value !== null) {
      output += String(resolved.value);
    }
  }
  return { value: output, usedFallback };
}

/**
 * Resolve a single expression. Returns unknown because context/config
 * expressions can resolve to objects, arrays, or primitives.
 */
export function resolveExpression(expr: Expression, ctx: ResolverContext): unknown {
  return resolveExpressionDetailed(expr, ctx).value;
}

/** Like `resolveExpression`, but also reports whether the result came from a fallback. */
export function resolveExpressionDetailed(expr: Expression, ctx: ResolverContext): ResolveResult {
  switch (expr.type) {
    case 'text':
      return { value: expr.text };

    case 'context': {
      // The optional transform applies to whatever the resolution yields —
      // the real value or a non-error fallback (count of a missing list is
      // an honest 0, not an error).
      const transform = (result: ResolveResult): ResolveResult =>
        (expr.transform ? { ...result, value: applyContextTransform(expr.transform, result.value) } : result);
      if (ctx.resolvePath) {
        const value = ctx.resolvePath(expr.contextKey, expr.path);
        if (value !== undefined && value !== null) return transform({ value });
      }
      if (expr.fallback.startsWith('error:')) {
        throw new Error(expr.fallback.replace('error:', ''));
      }
      if (expr.fallback.startsWith('defaultValue:')) {
        return transform({ value: expr.fallback.slice('defaultValue:'.length), usedFallback: true });
      }
      return transform({ value: expr.fallback || undefined, usedFallback: true });
    }

    case 'config': {
      if (ctx.serverConfig) {
        const value = getNestedValue(ctx.serverConfig, expr.path);
        if (value !== undefined && value !== null) return { value };
      }
      return { value: undefined, usedFallback: true };
    }

    case 'date': {
      const date = ctx.currentDate ?? new Date();
      return { value: resolveDateType(expr.dateType, date) };
    }

    case 'index': {
      const current = ctx.indices?.[expr.indexName] ?? 0;
      return { value: String(current).padStart(expr.length, '0') };
    }

    case 'parentIndex': {
      const current = ctx.indices?.['_parent'] ?? 0;
      return { value: String(current).padStart(expr.length, '0') };
    }

    case 'generate': {
      return { value: randomString(expr.characters, expr.length) };
    }

    case 'user': {
      return { value: ctx.currentUser?.name ?? expr.userId };
    }

    case 'mention': {
      // Display as @username (label captured at insert; falls back to the id).
      return { value: `@${expr.label || expr.userId}` };
    }

    case 'link': {
      return { value: expr.label || expr.url };
    }

    case 'menuLink': {
      // Emit markdown link syntax with the `herp-menu://` URL scheme so
      // downstream markdown renderers can detect the special URL and
      // render either a navigation link or a Button depending on
      // `expr.style`. Frontends without an override fall back to a plain
      // anchor — the scheme is then visible but the text is still
      // readable.
      const text = expr.text || expr.menuHid;
      return { value: `[${text}](herp-menu://${expr.menuHid}?style=${expr.style})` };
    }

    case 'translation': {
      const translated = ctx.translations?.[expr.textId];
      if (translated === undefined) ctx.onMissingKey?.(expr.textId);
      return { value: translated ?? expr.textId };
    }

    case 'translate': {
      // Resolve each replacer value-template against the context, then run
      // the shared translation templating (lookup + {{r}}/{{d}}/replace).
      // `onMissingKey` lets the resolved source text reach the untranslated
      // store, just like the frontend `t()`/`<T>` path.
      const replacements: Record<string, unknown> = {};
      if (expr.replacer) {
        for (const [name, valueTemplate] of Object.entries(expr.replacer)) {
          replacements[name] = resolve(valueTemplate, ctx);
        }
      }
      return { value: translateText(expr.text, replacements, ctx.translations ?? {}, ctx.onMissingKey) };
    }

    case 'depending': {
      return { value: undefined };
    }
  }
}

function resolveDateType(dateType: string, date: Date): string {
  switch (dateType) {
    case 'now':
      return date.toISOString();
    case 'yesterday': {
      const d = new Date(date);
      d.setDate(d.getDate() - 1);
      return d.toISOString();
    }
    case 'tomorrow': {
      const d = new Date(date);
      d.setDate(d.getDate() + 1);
      return d.toISOString();
    }
    default: {
      // Relative offset from now: `now±<n><unit>`, unit ∈ s/m/h/d/w/M/y
      // (e.g. "now-7d" = 7 days ago, "now+3M" = in 3 months). Returns ISO so it
      // compares correctly against stored ISO date strings.
      const rel = dateType.match(/^now([+-]\d+)([smhdwMy])$/);
      if (rel) {
        const amount = parseInt(rel[1], 10);
        const d = new Date(date);
        switch (rel[2]) {
          case 's': d.setSeconds(d.getSeconds() + amount); break;
          case 'm': d.setMinutes(d.getMinutes() + amount); break;
          case 'h': d.setHours(d.getHours() + amount); break;
          case 'd': d.setDate(d.getDate() + amount); break;
          case 'w': d.setDate(d.getDate() + amount * 7); break;
          case 'M': d.setMonth(d.getMonth() + amount); break;
          case 'y': d.setFullYear(d.getFullYear() + amount); break;
        }
        return d.toISOString();
      }
      // Otherwise a date-fns format string like "YY", "ww", "MM".
      return formatDate(date, dateType, DATE_FORMAT_OPTIONS);
    }
  }
}

/** `count` semantics mirror code: array length, string character count,
 *  object key count; nil counts as 0, other primitives via their string
 *  form (digits of a number). */
function applyContextTransform(transform: 'count', value: unknown): unknown {
  switch (transform) {
    case 'count': {
      if (value === undefined || value === null) return 0;
      if (Array.isArray(value)) return value.length;
      if (typeof value === 'string') return value.length;
      if (typeof value === 'object') return Object.keys(value).length;
      return String(value).length;
    }
  }
}

/** The part of Web Crypto that `generate` draws from; declared here because this package compiles
 *  without DOM or Node typings. */
interface RandomValuesSource {
  getRandomValues(array: Uint32Array): Uint32Array;
}

/** Web Crypto fills at most 65,536 bytes per call: 16,384 draws of 32 bits. */
const MAX_DRAWS_PER_CALL = 16_384;

/**
 * `length` characters drawn from `characters` with the platform's cryptographic random source, Web
 * Crypto, which browsers and Node both provide. Generated values serve as secrets (an api key's
 * secret is one), and `Math.random` can be predicted from a handful of its outputs.
 *
 * Every character is equally likely: where the alphabet does not fit the 32-bit range a whole number
 * of times, a draw from the remainder at the top would favour the first characters, so it is drawn
 * again (rejection sampling). Characters are UTF-16 code units, as `charAt` sees them.
 */
function randomString(characters: string, length: number): string {
  const size = characters.length;
  if (size === 0 || !(length > 0)) return '';
  const source = (globalThis as { crypto?: Partial<RandomValuesSource> }).crypto;
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new Error('generate needs a cryptographic random source (crypto.getRandomValues), and this runtime has none');
  }
  const range = 2 ** 32;
  const limit = range - (range % size);
  const draws = new Uint32Array(Math.min(Math.ceil(length), MAX_DRAWS_PER_CALL));
  let result = '';
  while (result.length < length) {
    source.getRandomValues(draws);
    for (const draw of draws) {
      if (draw >= limit) continue;
      result += characters.charAt(draw % size);
      if (result.length >= length) break;
    }
  }
  return result;
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const keys = path.split('.');
  let current: unknown = obj;
  for (const key of keys) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}
