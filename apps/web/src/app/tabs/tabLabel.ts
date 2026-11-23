/**
 * @file The text of a menu's resolved `tabLabel`: a static label is a UI string and is translated; an
 * expression (`{{…}}`) resolves to record data and stays as it is, except when the whole label is one
 * expression that fell back to its `defaultValue` (e.g. "Complaint" while the record is not there),
 * which is a UI string again.
 */

/** The shown tab text for a menu's `tabLabel` after it was resolved against the data context. */
export function tabLabelText(
    tabLabel: string,
    resolved: string,
    usedFallback: boolean | undefined,
    t: (text: string) => string,
): string {
    if (!tabLabel.includes("{{")) return t(resolved);
    const singleExpression = /^\{\{(?:(?!\{\{|\}\}).)*\}\}$/s.test(tabLabel.trim());
    return usedFallback && singleExpression ? t(resolved) : resolved;
}
