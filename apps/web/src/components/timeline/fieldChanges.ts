import type { IFieldChange, IVersion } from "herp-types";

/** Parse a version record's JSON-encoded `changes` into IFieldChange[]. */
export function parseChanges(version: Pick<IVersion, "changes">): IFieldChange[] {
    if (!version?.changes) return [];
    try {
        const parsed = JSON.parse(version.changes as unknown as string);
        return Array.isArray(parsed) ? parsed as IFieldChange[] : [];
    } catch {
        return [];
    }
}

export type ChangeKind = "changed" | "set" | "cleared";

/** Classify a change for phrasing: set (new), cleared (removed), or changed. */
export function changeKind(change: IFieldChange): ChangeKind {
    const hasBefore = change.before !== undefined && change.before !== null;
    const hasAfter = change.after !== undefined && change.after !== null;
    if (!hasBefore && hasAfter) return "set";
    if (hasBefore && !hasAfter) return "cleared";
    return "changed";
}

/** Render a value to a short display string for a change line. */
export function changeValueToString(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") {
        try { return JSON.stringify(value); } catch { return String(value); }
    }
    return String(value);
}
