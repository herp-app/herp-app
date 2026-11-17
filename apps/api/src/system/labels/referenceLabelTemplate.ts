import type { ResolverContext } from "herp-expressions";
import { hasExpressions, resolveDetailed } from "herp-expressions";
import _ from "lodash";

/**
 * A schema's reference label template, resolved against a document — the
 * server-side twin of the web's referenceTemplate helper, so a document carries
 * its label (`_label`) to every client the same way. Content schemas take the
 * template from the entity's `defaultReferenceLabel`; every other schema may
 * declare one and otherwise labels by its `label` field.
 *
 * Context key: `referencedContent` (current) with `field` accepted as a legacy
 * alias. The pill picker writes nested paths dot-joined with a leading `/`
 * (`/products.title`); slash separators are tolerated too. Any other context
 * key has no host context on the server and falls through to the expression's
 * own `defaultValue`.
 */

const CONTEXT_KEYS = ["referencedContent", "field"];

/** The template a schema with a `label` field uses unless it declares its own. */
export const LABEL_FIELD_TEMPLATE = "{{context(referencedContent:./label)}}";
const CONTEXT_RE = new RegExp(
    `\\{\\{context\\((?:${CONTEXT_KEYS.join("|")}):\\s*([^;)]+?)\\s*(?:;[^)]*)?\\)\\}\\}`,
    "g",
);

function normalizePath(raw: string): string {
    return raw.replace(/^\.?\//, "").replace(/\//g, ".");
}

/**
 * The reference paths a template needs populated: for
 * `referencedContent:/products.title` the document's `products` must be
 * resolved, so every non-leaf prefix is emitted as a dot path (`products`,
 * `products.category`, …). A direct field yields nothing.
 */
export function deriveLabelPopulatePaths(template: string | undefined): string[] {
    if (!template) { return []; }
    const out = new Set<string>();
    for (const match of template.matchAll(CONTEXT_RE)) {
        const segments = normalizePath(match[1]).split(".").map((s) => s.trim()).filter(Boolean);
        for (let i = 1; i < segments.length; i++) {
            out.add(segments.slice(0, i).join("."));
        }
    }
    return [...out];
}

/** True when the template can label a document at all (plain text would label every document the same). */
export function isLabelTemplate(template: unknown): template is string {
    return typeof template === "string" && template.trim().length > 0 && hasExpressions(template);
}

/**
 * Resolve the template against the document. `populated` carries the same
 * document with the template's reference paths resolved; a path is read from
 * there first and falls back to the plain values.
 */
export function resolveLabelTemplate(template: string, values: Record<string, unknown>, populated?: Record<string, unknown>): string {
    if (!isLabelTemplate(template)) { return ""; }
    const resolverContext: ResolverContext = {
        resolvePath(contextKey, path) {
            if (!CONTEXT_KEYS.includes(contextKey)) { return undefined; }
            const normalized = normalizePath(path);
            if (!normalized) { return values; }
            const fromPopulated = populated ? _.get(populated, normalized) : undefined;
            return fromPopulated !== undefined ? fromPopulated : _.get(values, normalized);
        },
    };
    const result = resolveDetailed(template, resolverContext);
    const label = typeof result.value === "string" ? result.value : String(result.value ?? "");
    return label.replace(/\s+/g, " ").trim();
}
