import type { IValues } from "herp-types";

/**
 * How a content document is labelled outside the web app — the same order the web's `getLabel`
 * uses: the label the API resolved from the entity's `defaultReferenceLabel` template (`_label`,
 * attached to every document it returns), else a heuristic over the document (title, label, name,
 * email, number, then the first displayable string field).
 */

const HID_SHAPE = /^[A-Za-z][A-Za-z0-9_]*\.[a-f0-9]{24}$/;
const SYSTEM_FIELDS = new Set(["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted", "type"]);
const PREFERRED_KEYS = ["title", "label", "name", "email", "number"];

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

/** The API's resolved label first, heuristic second, the hid when neither says anything. */
export function referenceLabel(record: IValues): string {
    const resolved = typeof record._label === "string" ? record._label.trim() : "";
    return resolved || heuristicLabel(record) || String(record._hid ?? "");
}

/** Every content hid inside a text, e.g. a log message naming records. */
export const CONTENT_HID_IN_TEXT = /Content__[A-Za-z0-9_]+__[A-Za-z0-9_]+\.[a-f0-9]{24}/g;
