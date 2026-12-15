import type {
  Expression,
  ContextExpression,
  ConfigExpression,
  DateExpression,
  DependingExpression,
  IndexExpression,
  ParentIndexExpression,
  GenerateExpression,
  UserExpression,
  MentionExpression,
  LinkExpression,
  MenuLinkExpression,
  TranslationExpression,
  TranslateExpression,
} from './types.js';
import { decodeBase64 } from './base64.js';
import { normalizeContextTransform } from './contextTransforms.js';
import { parseIndexScope } from './indexScope.js';

/**
 * @file Parses template strings with `{{function(args)}}` expressions into typed Expression
 * objects. Parsing never throws: a malformed parameter falls back to a safe default (an unknown or
 * malformed context transform is left out, an unknown function stays text).
 */

/**
 * Registry of expression parsers.
 * Each entry maps a function name to a parser that converts
 * the parameter string into a typed Expression.
 *
 * All expressions use `;` as parameter separator.
 * Example: {{context(formValues:/order;error:Please select an order)}}
 */
const expressionParsers: Record<string, (paramString: string) => Expression> = {

  context(paramString: string): ContextExpression {
    // Syntax: context(<key>:<path>;<fallback>;<transform>). The transform is the last parameter
    // and holds one transform: a chain (`count;truncate:5`) is rejected like a malformed one —
    // left out, so the value resolves untransformed.
    const [context, fallback = '', written = '', ...chained] = paramString.split(';');
    const [contextKey, path = ''] = context.split(':');
    const transform = chained.length === 0 ? normalizeContextTransform(written) : undefined;
    return {
      type: 'context', contextKey, path, fallback,
      ...(transform ? { transform } : {}),
    };
  },

  config(paramString: string): ConfigExpression {
    return { type: 'config', path: paramString };
  },

  date(paramString: string): DateExpression {
    return { type: 'date', dateType: paramString };
  },

  d(paramString: string): DependingExpression {
    const [contextKey, path = ''] = paramString.split(';');
    return { type: 'depending', contextKey, path };
  },

  index(paramString: string): IndexExpression {
    // Syntax: index(<name>;<length>;scope:<key>:<path>,…) — the scope is optional.
    const [indexName, lengthStr = '0', scopeParam] = paramString.split(';');
    const scope = parseIndexScope(scopeParam);
    return { type: 'index', indexName, length: parseInt(lengthStr, 10), ...(scope ? { scope } : {}) };
  },

  parentIndex(paramString: string): ParentIndexExpression {
    return { type: 'parentIndex', length: parseInt(paramString, 10) || 0 };
  },

  generate(paramString: string): GenerateExpression {
    const [lengthStr, characters = ''] = paramString.split(';');
    return { type: 'generate', length: parseInt(lengthStr, 10) || 0, characters: characters.trim() };
  },

  user(paramString: string): UserExpression {
    return { type: 'user', userId: paramString };
  },

  mention(paramString: string): MentionExpression {
    // Syntax: mention(<userHid|all>;<username>) — username captured at insert.
    const [userId = '', label = ''] = paramString.split(';');
    return { type: 'mention', userId: userId.trim(), label: label.trim() };
  },

  link(paramString: string): LinkExpression {
    const [url, label = ''] = paramString.split(';');
    return { type: 'link', url, label: label.trim() };
  },

  menuLink(paramString: string): MenuLinkExpression {
    // Syntax: menuLink(<menuHid>;<text>;<style>)
    // Trailing args are optional. `style` falls back to 'link'.
    const [menuHid = '', text = '', style = 'link'] = paramString.split(';');
    const styleSafe: MenuLinkExpression['style'] = style === 'button' ? 'button' : 'link';
    return { type: 'menuLink', menuHid: menuHid.trim(), text: text.trim(), style: styleSafe };
  },

  t(paramString: string): TranslationExpression {
    return { type: 'translation', textId: paramString };
  },

  translate(paramString: string): TranslateExpression {
    // Param is a base64-encoded JSON blob: { text, replacer? }.
    try {
      const decoded = JSON.parse(decodeBase64(paramString)) as Partial<TranslateExpression>;
      return {
        type: 'translate',
        text: typeof decoded.text === 'string' ? decoded.text : '',
        ...(decoded.replacer && typeof decoded.replacer === 'object'
          ? { replacer: decoded.replacer }
          : {}),
      };
    } catch {
      return { type: 'translate', text: '' };
    }
  },
};

/**
 * Matches any {{functionName(args)}} pattern.
 */
const EXPRESSION_REGEX = /\{\{(\w+)\((.*?)\)\}\}/g;

/**
 * Parse a template string into an array of Expression objects.
 *
 * Example:
 *   parse("Hello {{context(formValues:/name;)}} on {{date(now)}}")
 *   // => [
 *   //   { type: 'text', text: 'Hello ' },
 *   //   { type: 'context', contextKey: 'formValues', path: '/name', fallback: '' },
 *   //   { type: 'text', text: ' on ' },
 *   //   { type: 'date', dateType: 'now' },
 *   // ]
 */
export function parse(input: string): Expression[] {
  const result: Expression[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(EXPRESSION_REGEX)) {
    const fullMatch = match[0];
    const functionName = match[1];
    const paramString = match[2];
    const matchIndex = match.index!;

    // Add text before this match
    if (matchIndex > lastIndex) {
      const text = input.slice(lastIndex, matchIndex);
      if (text) {
        result.push({ type: 'text', text });
      }
    }

    // Parse the expression
    const parser = expressionParsers[functionName];
    if (parser) {
      result.push(parser(paramString));
    } else {
      // Unknown function - keep as text
      result.push({ type: 'text', text: fullMatch });
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  // Add remaining text
  if (lastIndex < input.length) {
    const text = input.slice(lastIndex);
    if (text) {
      result.push({ type: 'text', text });
    }
  }

  return result;
}

/**
 * Check if a string contains any {{...}} expression patterns.
 */
export function hasExpressions(input: string): boolean {
  return /\{\{(\w+)\((.*?)\)\}\}/.test(input);
}
