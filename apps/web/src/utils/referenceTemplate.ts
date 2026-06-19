import { resolveDetailed, hasExpressions, type ResolverContext } from 'herp-expressions';
import { get as lodashGet } from 'lodash';

/**
 * Shared helpers for reference/items "text" display widgets that render a
 * markdown template resolved against a (referenced) content document — e.g.
 * `{{context(referencedContent:/products.title)}}`.
 *
 * Context key: `referencedContent` (current) with `field` accepted as a legacy
 * alias. The pill picker writes nested paths dot-joined with a leading `/`
 * (`/products.title`); slash separators are tolerated too.
 */

const CONTEXT_KEYS = ['referencedContent', 'field'];
const CONTEXT_RE = new RegExp(
    `\\{\\{context\\((?:${CONTEXT_KEYS.join('|')}):\\s*([^;)]+?)\\s*(?:;[^)]*)?\\)\\}\\}`,
    'g',
);

function normalizePath(raw: string): string {
    return raw.replace(/^\.?\//, '').replace(/\//g, '.');
}

/**
 * Derive the reference populate paths a template needs from its context
 * expressions. For `referencedContent:/products.title` the content must have
 * `products` populated, so every non-leaf prefix is emitted as a dot path
 * (`products`, `products.category`, …). A single-segment path (a direct field)
 * yields nothing. The backend splits these on `.` for populateByPath.
 */
export function derivePopulatePaths(template: string | undefined): string[] {
    if (!template) return [];
    const out = new Set<string>();
    for (const match of template.matchAll(CONTEXT_RE)) {
        const segments = normalizePath(match[1]).split('.').map((s) => s.trim()).filter(Boolean);
        for (let i = 1; i < segments.length; i++) {
            out.add(segments.slice(0, i).join('.'));
        }
    }
    return [...out];
}

/** Append the derived populate paths to a content URL as `?populate=` params. */
export function withPopulate(contentUrl: string, populate: string[]): string {
    if (!populate.length) return contentUrl;
    return contentUrl + '?' + populate.map((p) => 'populate=' + encodeURIComponent(p)).join('&');
}

/**
 * Resolve a template against a content document: context expressions
 * (`referencedContent` / legacy `field`) read from `content` via the dotted
 * path; nested paths resolve when the content is populated along them. Static
 * templates pass through; returns '' for empty.
 */
export function resolveTemplate(template: string | undefined, content: unknown): string {
    if (!template) return '';
    if (!hasExpressions(template)) return template;
    if (content === undefined || content === null) return '';
    const resolverContext: ResolverContext = {
        resolvePath(contextKey, path) {
            if (!CONTEXT_KEYS.includes(contextKey)) return undefined;
            const normalized = normalizePath(path);
            if (!normalized) return content;
            return lodashGet(content as object, normalized);
        },
    };
    const result = resolveDetailed(template, resolverContext);
    return typeof result.value === 'string' ? result.value : String(result.value ?? '');
}
