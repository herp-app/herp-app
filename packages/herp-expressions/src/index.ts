/**
 * @file Public entry of herp-expressions: parsing, stringifying and resolving `{{function(args)}}`
 * templates, the context transforms and the expression types.
 */

export { parse, hasExpressions } from './parser.js';
export { stringify } from './stringifier.js';
export { translateText } from './translate.js';
export { encodeBase64, decodeBase64 } from './base64.js';
export { resolve, resolveExpressions, resolveDetailed, resolveExpressionsDetailed, resolveExpression, resolveExpressionDetailed } from './resolver.js';
export { readContextTransform, normalizeContextTransform } from './contextTransforms.js';
export { indexDrawKey, indexScopeText, parseIndexScope } from './indexScope.js';
export type { ResolveResult } from './resolver.js';
export type {
  Expression,
  ExpressionType,
  ExpressionConfig,
  ResolverContext,
  ContextExpression,
  ContextTransform,
  ContextTransformSpec,
  ConfigExpression,
  DateExpression,
  DependingExpression,
  IndexExpression,
  IndexScopeEntry,
  ParentIndexExpression,
  GenerateExpression,
  UserExpression,
  MentionExpression,
  LinkExpression,
  MenuLinkExpression,
  TranslationExpression,
  TranslateExpression,
  TextExpression,
} from './types.js';
