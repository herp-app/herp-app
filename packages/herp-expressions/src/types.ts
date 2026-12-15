/**
 * @file Types of herp-expressions: the parsed expression shapes and the ResolverContext the
 * resolver reads from.
 */

/**
 * All supported expression types in the {{function(args)}} syntax.
 */
export type ExpressionType =
  | 'context'
  | 'config'
  | 'date'
  | 'depending'
  | 'index'
  | 'parentIndex'
  | 'generate'
  | 'user'
  | 'mention'
  | 'link'
  | 'menuLink'
  | 'translation'
  | 'translate'
  | 'text';

/**
 * A parsed expression from a template string.
 * Either a function expression like {{context(...)}} or plain text.
 */
export type Expression =
  | ContextExpression
  | ConfigExpression
  | DateExpression
  | DependingExpression
  | IndexExpression
  | ParentIndexExpression
  | GenerateExpression
  | UserExpression
  | MentionExpression
  | LinkExpression
  | MenuLinkExpression
  | TranslationExpression
  | TranslateExpression
  | TextExpression;

export interface ContextExpression {
  type: 'context';
  contextKey: string;
  path: string;
  fallback: string;
  /** Optional value transform, the expression's third and last parameter
   *  (`{{context(key:path;fallback;transform)}}`). Order: the value is resolved first; when it is
   *  nil an `error:` fallback throws (no transform runs), a `defaultValue:` fallback takes its
   *  place — and only then the transform runs on whatever came out, fallback included.
   *
   *  One transform per expression: a chain such as `count;truncate:5` is rejected, as is a
   *  malformed transform (unknown name, a bad truncate length). The parser has no error channel,
   *  so a rejected transform is left out — as it always did for an unknown name — and the value
   *  resolves untransformed.
   *   - `count` — array length, string length (code semantics), object key count; nil counts as 0.
   *   - `truncate:N` — N a positive integer: a string has its whitespace runs (line breaks too)
   *     collapsed to single spaces and is trimmed; when it is still longer than N characters (code
   *     units, as `count` measures) it is cut, at the last word boundary within the last fifth of N
   *     when there is one, and ends in `…`, which counts within N. Numbers and booleans become
   *     strings first; arrays, objects and nil pass through unchanged.
   *   - `hids` — the hids behind a value as a list, e.g. for a `$in` filter: a list gives its
   *     entries, a map (the `fields` of an entity) its values, a single record (an object with a
   *     non-empty `_hid`) itself. A string entry is taken as it is, a record gives its `_hid`, other entries
   *     are left out. Nil, numbers, booleans and text pass through, so a fallback text stays one.
   *     Example `{{context(formValues:/entity/fields;defaultValue:…;hids)}}`. */
  transform?: ContextTransform;
}

/** A context transform as written in the template. The parser only keeps the canonical form
 *  (`truncate:` with a positive integer without leading zeros); see `readContextTransform`. */
export type ContextTransform = 'count' | 'hids' | `truncate:${number}`;

/** A ContextTransform decoded into its name and, for `truncate`, the maximum length. */
export type ContextTransformSpec =
  | { name: 'count' }
  | { name: 'hids' }
  | { name: 'truncate'; length: number };

export interface ConfigExpression {
  type: 'config';
  path: string;
}

export interface DateExpression {
  type: 'date';
  dateType: string;
}

export interface DependingExpression {
  type: 'depending';
  contextKey: string;
  path: string;
}

export interface IndexExpression {
  type: 'index';
  indexName: string;
  length: number;
  /** Optional scope, the third parameter (`{{index(name;length;scope:record:/a,record:/b)}}`):
   *  context paths whose values pick one counter per value combination. Absent when the index
   *  counts over everything. */
  scope?: IndexScopeEntry[];
}

/** One context path of an index scope, in the notation of `context(...)` (`record:/product.code`). */
export interface IndexScopeEntry {
  contextKey: string;
  path: string;
}

export interface ParentIndexExpression {
  type: 'parentIndex';
  length: number;
}

export interface GenerateExpression {
  type: 'generate';
  length: number;
  characters: string;
}

export interface UserExpression {
  type: 'user';
  userId: string;
}

/**
 * A user mention authored via the `@` picker. `userId` is the mentioned user's
 * hid, or the literal `"all"` for `@all`. `label` is the username captured at
 * insert time (display); the backend extracts `userId` to create notifications.
 */
export interface MentionExpression {
  type: 'mention';
  userId: string;
  label: string;
}

export interface LinkExpression {
  type: 'link';
  url: string;
  label: string;
}

/**
 * A pointer to a saved menu entry. Renders at runtime as either an inline
 * link or a button depending on `style`. The text shown is `text` when
 * provided, otherwise the menu's own label (resolved by the renderer).
 */
export interface MenuLinkExpression {
  type: 'menuLink';
  menuHid: string;
  text: string;
  style: 'link' | 'button';
}

export interface TranslationExpression {
  type: 'translation';
  textId: string;
}

/**
 * A translate region authored in the data-input editor as a `{ … }` wrapper
 * with text + markdown between the pills. Serialized atomically as
 * `{{translate(<base64 JSON>)}}` so the inner text — which may carry `$var`
 * placeholders and `{{r(...)}}` / `{{d(...)}}` markers — is opaque to the
 * expression parser (avoids the nested-`{{}}` limit and the `{{d}}` clash
 * with the `depending` expression). At resolve time the `replacer` value
 * templates are resolved against the context and fed to `translateText`.
 */
export interface TranslateExpression {
  type: 'translate';
  /** Source text / translation key, with optional `$var` placeholders and
   *  `{{d(...)}}` plural conditionals. */
  text: string;
  /** Replacement variables: placeholder name → a herp-expression template
   *  string that resolves to the value (e.g. `{{context(formValues:/n)}}`). */
  replacer?: Record<string, string>;
}

export interface TextExpression {
  type: 'text';
  text: string;
}

/**
 * Configuration for which expression types are allowed in a given context.
 */
export interface ExpressionConfig {
  allowed: ExpressionType[];
}

/**
 * Context provided for resolving expressions at runtime.
 * All fields are optional - only provide what's available in the current environment.
 */
export interface ResolverContext {
  formValues?: Record<string, unknown>;
  serverConfig?: Record<string, unknown>;
  currentUser?: { id: string; name: string };
  /** Counter values for {{index(name;length)}}, by the expression's draw key (`indexDrawKey`: the
   *  counter name, plus the scope for a scoped index). Resolving never draws a number: the server
   *  draws them beforehand (CounterService, in the async prepare pass of a write) and hands them
   *  in here; without an entry the expression resolves to 0. */
  indices?: Record<string, number>;
  translations?: Record<string, string>;
  currentDate?: Date;
  resolvePath?: (contextKey: string, path: string) => unknown;
  /** Invoked with a source string that has no entry in `translations`, so the
   *  caller can register it for translation (e.g. report to the untranslated
   *  store). Mirrors `translateText`'s `onMissingKey`; lets `translate` / `t`
   *  expressions feed the same collection as the frontend `t()`/`<T>`. */
  onMissingKey?: (key: string) => void;
}
