import type { IValues } from "herp-types";
import { hasExpressions, resolveDetailed, type ResolverContext } from "herp-expressions";
import lodash from "lodash";

/**
 * How a content document is labelled outside the web app — the same order the web's reference
 * widgets use: the referenced entity's `defaultReferenceLabel` template, else a heuristic over
 * the document (title, label, name, email, number, then the first displayable string field).
 */

const CONTEXT_KEYS = new Set(["referencedContent", "field"]);
const HID_SHAPE = /^[A-Za-z][A-Za-z0-9_]*\.[a-f0-9]{24}$/;
const SYSTEM_FIELDS = new Set(["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted", "type"]);
const PREFERRED_KEYS = ["title", "label", "name", "email", "number"];

function normalizePath(raw: string): string {
    return raw.replace(/^\.?\//, "").replace(/\//g, ".");
}

/** The paths a label template walks into references, so the record can be populated along them. */
export function labelPopulatePaths(template: string | undefined): Array<string> {
    if (!template) return [];
    const out = new Set<string>();
    const re = /\{\{context\((?:referencedContent|field):\s*([^;)]+?)\s*(?:;[^)]*)?\)\}\}/g;
    for (const match of template.matchAll(re)) {
        const segments = normalizePath(match[1]).split(".").map((s) => s.trim()).filter(Boolean);
        for (let i = 1; i < segments.length; i++) {
            out.add(segments.slice(0, i).join("."));
        }
    }
    return [...out];
}

/** Resolves a `defaultReferenceLabel` template against a document; '' when the template is static. */
export function labelFromTemplate(template: string | undefined, record: IValues): string {
    if (!template || !hasExpressions(template)) return "";
    const context: ResolverContext = {
        resolvePath(contextKey, path) {
            if (!CONTEXT_KEYS.has(contextKey)) return undefined;
            const normalized = normalizePath(path);
            return normalized ? lodash.get(record, normalized) : record;
        },
    };
    const result = resolveDetailed(template, context);
    return typeof result.value === "string" ? result.value.trim() : String(result.value ?? "").trim();
}

/** The generic label of a document: a preferred key, else the first displayable string field. */
export function heuristicLabel(record: IValues): string {
    for (const key of PREFERRED_KEYS) {
        const value = record[key];
        if (typeof value === "string" && value.length > 0) return value;
    }
    for (const [key, value] of Object.entries(record)) {
        if (key.startsWith("_") || SYSTEM_FIELDS.has(key)) continue;
        if (typeof value !== "string" || value.length === 0 || HID_SHAPE.test(value)) continue;
        return value;
    }
    return "";
}

/** Template first, heuristic second, the hid when neither says anything. */
export function referenceLabel(record: IValues, template?: string): string {
    return labelFromTemplate(template, record) || heuristicLabel(record) || String(record._hid ?? "");
}

/** Every content hid inside a text, e.g. a log message naming records. */
export const CONTENT_HID_IN_TEXT = /Content__[A-Za-z0-9_]+__[A-Za-z0-9_]+\.[a-f0-9]{24}/g;
