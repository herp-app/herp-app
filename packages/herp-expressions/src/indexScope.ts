import type { IndexExpression, IndexScopeEntry } from './types.js';

/**
 * @file The scope of a counter in `{{index(name;length;scope:…)}}`: context paths whose values pick
 * one counter per value combination, for example one running number per product. The scope is
 * written as `scope:` and a comma-separated list of `<contextKey>:<path>`, the path notation of
 * `context(...)`. Which counter a scoped index draws from is the caller's business (it knows the
 * values); the resolver only looks the drawn value up under the expression's draw key.
 */

/** The prefix of the third `index` parameter that holds the scope. */
const SCOPE_PREFIX = 'scope:';

/**
 * Reads the scope parameter of an `index` expression. Undefined when the parameter is no scope,
 * names no path, or holds an entry without a context key or a path — such a scope cannot pick a
 * counter (configuration validation reports it, see `indexScopeText`).
 */
export function parseIndexScope(parameter: string | undefined): IndexScopeEntry[] | undefined {
  const text = parameter?.trim() ?? '';
  if (!text.startsWith(SCOPE_PREFIX)) return undefined;
  const entries: IndexScopeEntry[] = [];
  for (const written of text.slice(SCOPE_PREFIX.length).split(',')) {
    const entry = written.trim();
    const separator = entry.indexOf(':');
    const contextKey = separator > 0 ? entry.slice(0, separator).trim() : '';
    const path = separator > 0 ? entry.slice(separator + 1).trim() : '';
    if (!contextKey || !path) return undefined;
    entries.push({ contextKey, path });
  }
  return entries.length > 0 ? entries : undefined;
}

/** The scope as written in a template (`scope:record:/a,record:/b`); empty without a scope. */
export function indexScopeText(expression: IndexExpression): string {
  if (!expression.scope?.length) return '';
  return SCOPE_PREFIX + expression.scope.map((entry) => `${entry.contextKey}:${entry.path}`).join(',');
}

/**
 * The key the drawn value of an index expression is handed in under (`ResolverContext.indices`):
 * the counter name, and for a scoped index the name with its scope. So `{{index(a;3)}}` and
 * `{{index(a;3;scope:record:/x)}}` in one template never share a value.
 */
export function indexDrawKey(expression: IndexExpression): string {
  const scope = indexScopeText(expression);
  return scope ? `${expression.indexName};${scope}` : expression.indexName;
}
