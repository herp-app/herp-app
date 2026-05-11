/** Case-insensitive substring check for label-based search inputs. */
export function matchesSearch(label: string | undefined, search: string): boolean {
    if (!search) return true;
    return (label ?? '').toLowerCase().includes(search.toLowerCase());
}

/** Stable label-sort with empty-label tolerance. */
export function sortByLabel<T extends { label?: string }>(items: T[]): T[] {
    return [...items].sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
}
