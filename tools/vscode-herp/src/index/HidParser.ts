/**
 * Parses Herp _hid strings.
 *
 * Standard form:        Type.<24-hex>            e.g. Bundle.6179165c20b32aa362bfba11
 * Field subtype form:   Field__<sub>.<24-hex>    e.g. Field__number.640708fe558ee1e18d8e0dce
 * Content form:         Content__<bundle>__<entity>.<24-hex>
 * Nested block form:    Field_block_<hex>_<key>.<24-hex>  (kept opaque — resolved by lookup)
 */

export interface ParsedHid {
    raw: string;
    type: string;          // CamelCase prefix as written, e.g. "FieldWidget", "Field__number"
    baseType: string;      // High-level type, e.g. "Field", "Content", "FieldWidget"
    subType?: string;      // Field subtype like "number" or content's bundle__entity payload
    objectId: string;      // 24-char hex
}

// Permissive matcher: anything before a single dot followed by 24 hex chars.
// We allow letters, digits, and underscores in the type segment so the variants above all match.
export const HID_REGEX = /\b([A-Z][A-Za-z0-9_]*)\.([a-f0-9]{24})\b/g;

export function parseHid(raw: string): ParsedHid | undefined {
    const match = /^([A-Z][A-Za-z0-9_]*)\.([a-f0-9]{24})$/.exec(raw);
    if (!match) return undefined;
    const [, type, objectId] = match;

    if (type.startsWith("Field__")) {
        const subType = type.slice("Field__".length);
        return { raw, type, baseType: "Field", subType, objectId };
    }
    if (type.startsWith("Content__")) {
        const subType = type.slice("Content__".length);
        return { raw, type, baseType: "Content", subType, objectId };
    }
    if (type.startsWith("Field_block_")) {
        // Block-nested field references — keep type as-is, no subtype split.
        return { raw, type, baseType: "Field_block", objectId };
    }
    return { raw, type, baseType: type, objectId };
}

/**
 * Returns all _hid occurrences in a string, with their start offsets.
 */
export function findHids(text: string): Array<{ hid: ParsedHid; start: number; end: number }> {
    const out: Array<{ hid: ParsedHid; start: number; end: number }> = [];
    HID_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = HID_REGEX.exec(text))) {
        const parsed = parseHid(m[0]);
        if (parsed) {
            out.push({ hid: parsed, start: m.index, end: m.index + m[0].length });
        }
    }
    return out;
}

/**
 * Plural directory name for a config type (mirrors apps/api/src/system/configurations/ConfigurationDAO.ts).
 */
export function pluralizeType(type: string): string {
    if (type.endsWith("y") && !/[aeiou]y$/i.test(type)) {
        return type.slice(0, -1) + "ies";
    }
    if (/(?:s|x|z|ch|sh)$/i.test(type)) {
        return type + "es";
    }
    return type + "s";
}

/**
 * CamelCase _hid prefix for a given lowercase yaml `type:` value.
 * Mirrors the conventions in apps/api/src/system. Special-cases field subtypes.
 */
export function hidPrefixForType(type: string, fieldType?: string): string {
    if (type === "field" && fieldType) {
        return `Field__${fieldType}`;
    }
    return type.charAt(0).toUpperCase() + type.slice(1);
}
