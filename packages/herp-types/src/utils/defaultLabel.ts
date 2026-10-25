import { isHid } from "../hid/index.js";

/**
 * @file `defaultLabelOf`: the label of a document whose entity has no reference label template.
 */

/** Fields that name a document, most specific first. */
export const DEFAULT_LABEL_FIELDS = ["title", "label", "name", "email", "number"] as const;

/** Fields every document carries that never name it. */
const SYSTEM_FIELDS = new Set(["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted", "type"]);

function displayable(value: unknown): string | undefined {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value !== "string") return undefined;
    const text = value.replace(/\s+/g, " ").trim();
    if (text.length === 0 || isHid(text)) return undefined;
    return text;
}

/**
 * The label of a document whose schema declares no reference label template (or whose template
 * resolves to nothing): the first non-empty of `title`, `label`, `name`, `email`, `number`, else
 * the first displayable own string field. System fields (`_`-prefixed, createdBy/At, updatedBy/At,
 * deleted, type), empty strings and hid-shaped values are skipped — a hid carries no user-facing
 * text. Key order follows the values object, which on API output mirrors the schema's field order.
 *
 * Same heuristic as the web's `getLabelKey` auto mode, except that an empty preferred field falls
 * through to the next one instead of yielding an empty label.
 */
export function defaultLabelOf(values: Record<string, unknown> | undefined): string | undefined {
    if (!values) return undefined;
    for (const key of DEFAULT_LABEL_FIELDS) {
        const label = displayable(values[key]);
        if (label) return label;
    }
    for (const [key, value] of Object.entries(values)) {
        if (key.startsWith("_") || SYSTEM_FIELDS.has(key)) continue;
        if (typeof value !== "string") continue;
        const label = displayable(value);
        if (label) return label;
    }
    return undefined;
}
