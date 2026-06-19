/**
 * Derive the reference populate paths a template needs from its
 * `{{context(referencedContent:/a.b.c)}}` expressions (legacy `field:` key also
 * matched). The pill picker writes nested paths dot-joined with a leading `/`
 * (`/products.title`); slash-separated paths are tolerated too. For
 * `referencedContent:/products.title` the referenced content must have
 * `products` populated to an object so `products.title` resolves — so we emit
 * every non-leaf prefix as a dot path (`products`, `products.category`, …). The
 * backend splits these on `.` for populateByPath.
 *
 * A single-segment path (`referencedContent:/title`) needs no population — the
 * field is on the directly-referenced document — so it yields nothing.
 */
const REFERENCED_CONTEXT_RE = /\{\{context\((?:referencedContent|field):\s*([^;)]+?)\s*(?:;[^)]*)?\)\}\}/g;

export function derivePopulatePaths(template: string | undefined): string[] {
    if (!template) return [];
    const out = new Set<string>();
    for (const match of template.matchAll(REFERENCED_CONTEXT_RE)) {
        const segments = match[1]
            .replace(/^\.?\//, '') // strip a leading `./` or `/`
            .replace(/\//g, '.')   // normalize any `/` separators to `.`
            .split('.')
            .map((s) => s.trim())
            .filter(Boolean);
        for (let i = 1; i < segments.length; i++) {
            out.add(segments.slice(0, i).join('.'));
        }
    }
    return [...out];
}
