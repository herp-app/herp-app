import type { Expression, ResolverContext } from './types.js';
import { parse } from './parser.js';
import { format as formatDate } from 'date-fns';

/**
 * Resolve a template string by replacing all expressions with their values.
 * Returns a string when the template contains mixed text+expressions.
 * Returns the raw resolved value when the template is a single expression
 * (e.g. "{{context(formValues:/items;)}}" can resolve to an array).
 */
export function resolve(input: string, context: ResolverContext): unknown {
  const expressions = parse(input);
  return resolveExpressions(expressions, context);
}

/**
 * Resolve an array of parsed expressions.
 * If there's a single non-text expression, returns its raw value (may be object/array).
 * If there are multiple expressions or mixed with text, returns a concatenated string.
 */
export function resolveExpressions(expressions: Expression[], context: ResolverContext): unknown {
  // Single expression (no surrounding text) → return raw value to preserve type
  const nonText = expressions.filter(e => e.type !== 'text');
  const textOnly = expressions.filter(e => e.type === 'text');
  const allTextEmpty = textOnly.every(e => e.type === 'text' && !e.text);

  if (nonText.length === 1 && allTextEmpty) {
    return resolveExpression(nonText[0], context);
  }

  // Multiple expressions or mixed with text → concatenate as string
  let output = '';
  for (const expr of expressions) {
    const resolved = resolveExpression(expr, context);
    if (resolved !== undefined && resolved !== null) {
      output += String(resolved);
    }
  }
  return output;
}

/**
 * Resolve a single expression. Returns unknown because context/config
 * expressions can resolve to objects, arrays, or primitives.
 */
export function resolveExpression(expr: Expression, ctx: ResolverContext): unknown {
  switch (expr.type) {
    case 'text':
      return expr.text;

    case 'context': {
      if (ctx.resolvePath) {
        const value = ctx.resolvePath(expr.contextKey, expr.path);
        if (value !== undefined && value !== null) return value;
      }
      if (expr.fallback.startsWith('error:')) {
        throw new Error(expr.fallback.replace('error:', ''));
      }
      if (expr.fallback.startsWith('defaultValue:')) {
        return expr.fallback.slice('defaultValue:'.length);
      }
      return expr.fallback || undefined;
    }

    case 'config': {
      if (ctx.serverConfig) {
        const value = getNestedValue(ctx.serverConfig, expr.path);
        if (value !== undefined && value !== null) return value;
      }
      return undefined;
    }

    case 'date': {
      const date = ctx.currentDate ?? new Date();
      return resolveDateType(expr.dateType, date);
    }

    case 'index': {
      const current = ctx.indexResolver
        ? ctx.indexResolver(expr.indexName)
        : (ctx.indices?.[expr.indexName] ?? 0);
      return String(current).padStart(expr.length, '0');
    }

    case 'parentIndex': {
      const current = ctx.indices?.['_parent'] ?? 0;
      return String(current).padStart(expr.length, '0');
    }

    case 'generate': {
      let result = '';
      for (let i = 0; i < expr.length; i++) {
        result += expr.characters.charAt(Math.floor(Math.random() * expr.characters.length));
      }
      return result;
    }

    case 'user': {
      return ctx.currentUser?.name ?? expr.userId;
    }

    case 'link': {
      return expr.label || expr.url;
    }

    case 'translation': {
      return ctx.translations?.[expr.textId] ?? expr.textId;
    }

    case 'depending': {
      return undefined;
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
    default:
      // Use date-fns for format strings like "YY", "ww", "MM"
      return formatDate(date, dateType);
  }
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
