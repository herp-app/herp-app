/**
 * @file Rules of the "Save changes?" question (designer, 2026-12-04): the unsaved records of a tab
 * are its page's form and the forms open in the page's record column, each at its level of the column.
 * They are saved from the column's top level down and the page last, so a new address is set in the
 * new customer and the new customer in the order before those are saved. A record opened on another
 * one in the column (the new address on the new customer) is kept only together with it.
 */

/** One form with unsaved changes, as the question lists it. */
export interface UnsavedRecord {
    id: string;
    /** "Order 4711", "New customer", already translated. */
    title: string;
    /** "2 changes", "Not created yet, in the column", already translated. */
    detail: string;
    /** Level in the page's record column (0 = first); `null` = the page itself. */
    depth: number | null;
    /** The record window in the column the form sits in; none for the page. */
    dockEntryId?: string;
}

/** The records in the order they are saved: the column's top level first, the page last. */
export function saveOrder<T extends UnsavedRecord>(records: ReadonlyArray<T>): T[] {
    const rank = (record: UnsavedRecord) => (record.depth === null ? -1 : record.depth);
    return [...records].sort((a, b) => rank(b) - rank(a));
}

/** The listed record one level below `record` in the column (the one it was opened on), if listed. */
export function parentOf<T extends UnsavedRecord>(record: T, records: ReadonlyArray<T>): T | undefined {
    if (record.depth === null || record.depth === 0) return undefined;
    return records.find((other) => other.depth === record.depth! - 1);
}

/** Whether `record` can be kept with the ticks in `ticked`: every listed record below it is kept too. */
export function keepable(record: UnsavedRecord, records: ReadonlyArray<UnsavedRecord>, ticked: ReadonlySet<string>): boolean {
    const parent = parentOf(record, records);
    return !parent || (ticked.has(parent.id) && keepable(parent, records, ticked));
}
