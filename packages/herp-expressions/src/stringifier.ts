import type { Expression } from './types.js';
import { encodeBase64 } from './base64.js';
import { indexScopeText } from './indexScope.js';

/**
 * @file Writes parsed expressions back into a template string. An expression without its optional
 * parameters (a context transform, an index scope) is written exactly as before they existed.
 */

/**
 * Convert an array of Expression objects back to a template string.
 *
 * Example:
 *   stringify([
 *     { type: 'text', text: 'FA-' },
 *     { type: 'index', indexName: 'order', length: 8 },
 *   ])
 *   // => "FA-{{index(order;8)}}"
 */
export function stringify(expressions: Expression[]): string {
  return expressions.map(stringifyExpression).join('');
}

function stringifyExpression(expr: Expression): string {
  switch (expr.type) {
    case 'text':
      return expr.text;
    case 'context':
      // Two-param form stays canonical — the transform only serializes when set.
      return expr.transform
        ? `{{context(${expr.contextKey}:${expr.path};${expr.fallback};${expr.transform})}}`
        : `{{context(${expr.contextKey}:${expr.path};${expr.fallback})}}`;
    case 'config':
      return `{{config(${expr.path})}}`;
    case 'date':
      return `{{date(${expr.dateType})}}`;
    case 'depending':
      return `{{d(${expr.contextKey};${expr.path})}}`;
    case 'index': {
      const scope = indexScopeText(expr);
      return scope
        ? `{{index(${expr.indexName};${expr.length};${scope})}}`
        : `{{index(${expr.indexName};${expr.length})}}`;
    }
    case 'parentIndex':
      return `{{parentIndex(${expr.length})}}`;
    case 'generate':
      return `{{generate(${expr.length};${expr.characters})}}`;
    case 'user':
      return `{{user(${expr.userId})}}`;
    case 'mention':
      return `{{mention(${expr.userId};${expr.label})}}`;
    case 'link':
      return `{{link(${expr.url};${expr.label})}}`;
    case 'menuLink':
      return `{{menuLink(${expr.menuHid};${expr.text};${expr.style})}}`;
    case 'translation':
      return `{{t(${expr.textId})}}`;
    case 'translate':
      return `{{translate(${encodeBase64(JSON.stringify({
        text: expr.text,
        ...(expr.replacer ? { replacer: expr.replacer } : {}),
      }))})}}`;
  }
}
