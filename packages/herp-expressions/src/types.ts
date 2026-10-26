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
  /** Optional value transform applied AFTER resolution (incl. non-error
   *  fallbacks): currently `count` — array length, string length (code
   *  semantics), object key count; nil counts as 0. */
  transform?: ContextTransform;
}

export type ContextTransform = 'count';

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
  /** Counter values by name for {{index(name;length)}}. Resolving never draws a number: the
   *  server draws them beforehand (CounterService, in the async prepare pass of a write) and
   *  hands them in here; without an entry the expression resolves to 0. */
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
