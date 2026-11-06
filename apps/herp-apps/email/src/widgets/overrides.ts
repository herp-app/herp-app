/**
 * @file The field value of the preview widget: the edited slot texts as a JSON
 * object of slot key → text — the same protocol the PDF app's preview uses,
 * which the sendMail node reads as `overrides`.
 */

/** The edited texts a field value holds; nothing for an empty or unreadable value. */
export function parseOverrides(value: unknown): Record<string, string> {
    if (typeof value !== "string" || value.trim().length === 0) return {};
    try {
        const parsed: unknown = JSON.parse(value);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        return Object.fromEntries(
            Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
        );
    } catch {
        return {};
    }
}

/** The field value for a set of edited texts; empty when nothing was edited. */
export function serializeOverrides(overrides: Record<string, string>): string | null {
    return Object.keys(overrides).length > 0 ? JSON.stringify(overrides) : null;
}
