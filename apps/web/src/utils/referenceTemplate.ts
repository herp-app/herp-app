import { resolveDetailed, hasExpressions, type ResolverContext } from 'herp-expressions';
import { resolveContextValue, type ContextData } from 'herp-context';
import { get as lodashGet } from 'lodash';

/**
 * @file Shared helpers for templates resolved against a (referenced) content document: the label
 * override of the reference widgets and the reference/items "text" display widgets, e.g.
 * `{{context(referencedContent:/products.title)}}`. They list the paths of the record a template
 * reads, the reference chains to populate for them, and whether it also reads the host context.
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
    const out = new Set<string>();
    for (const path of templateContentPaths(template)) {
        const segments = path.split('.');
        for (let i = 1; i < segments.length; i++) {
            out.add(segments.slice(0, i).join('.'));
        }
    }
    return [...out];
}

/**
 * The paths of the referenced record a template reads (`referencedContent` or the legacy `field`
 * key), dot-joined, each once and in the order of the template. Pills of other keys are left out.
 */
export function templateContentPaths(template: string | undefined): string[] {
    if (!template) return [];
    const out = new Set<string>();
    for (const match of template.matchAll(CONTEXT_RE)) {
        const path = normalizePath(match[1]).split('.').map((s) => s.trim()).filter(Boolean).join('.');
        if (path) out.add(path);
    }
    return [...out];
}

/** Any context pill, its key in group 1. */
const ANY_CONTEXT_RE = /\{\{context\(\s*([^:;)\s]+)\s*:/g;

/**
 * True when a pill of the template reads a key of the host context (`currentUser`,
 * `contentValues`, …), not only the referenced record. Only then a widget needs the merged data
 * context to resolve it.
 */
export function usesHostContext(template: string | undefined): boolean {
    if (!template) return false;
    for (const match of template.matchAll(ANY_CONTEXT_RE)) {
        if (!CONTEXT_KEYS.includes(match[1])) return true;
    }
    return false;
}

/** Append the derived populate paths to a content URL as `?populate=` params. */
export function withPopulate(contentUrl: string, populate: string[]): string {
    if (!populate.length) return contentUrl;
    return contentUrl + '?' + populate.map((p) => 'populate=' + encodeURIComponent(p)).join('&');
}

/**
 * Resolve a template against a content document AND the surrounding data-context
 * chain: `referencedContent` / legacy `field` read from `content` via the dotted
 * path (nested paths resolve when the content is populated along them); every
 * OTHER key (`currentUser`, `contentValues`, `contentId`, `hostContext`, …)
 * resolves against `contextData` (the merged chain the caller passes) — so a
 * reference template can also reference host-scope keys, matching what the
 * designer's pill picker offers. Static templates pass through; returns '' for
 * empty.
 */
export function resolveTemplate(template: string | undefined, content: unknown, contextData?: ContextData): string {
    if (!template) return '';
    if (!hasExpressions(template)) return template;
    if (content === undefined || content === null) return '';
    const resolverContext: ResolverContext = {
        resolvePath(contextKey, path) {
            if (CONTEXT_KEYS.includes(contextKey)) {
                const normalized = normalizePath(path);
                if (!normalized) return content;
                return lodashGet(content as object, normalized);
            }
            // Any other key → the host data-context chain (off-chain no longer).
            return contextData ? resolveContextValue(contextData, contextKey, path) : undefined;
        },
    };
    const result = resolveDetailed(template, resolverContext);
    return typeof result.value === 'string' ? result.value : String(result.value ?? '');
}
