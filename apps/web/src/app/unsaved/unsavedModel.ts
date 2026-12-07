/**
 * @file Rules of the "Save changes?" question: the unsaved records of a tab are its page's form, the
 * forms open in the page's record column, each at its level of the column, and the small forms open
 * right below a field (`inline`), on the page or in a column level. They are saved from the column's
 * top level down and the page last, a form below a field just before the record it sits in, so a new
 * address is set in the new customer and the new customer in the order before those are saved. A
 * record opened on another one (the new address on the new customer, in the column or below its
 * field) is kept only together with it; the column's first level and a form below a field of the page
 * stand on their own.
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
    /** A small form open right below a field of the record at `depth` (not a level of its own). */
    inline?: boolean;
}

/** The records in the order they are saved: the column's top level first, the page last. */
export function saveOrder<T extends UnsavedRecord>(records: ReadonlyArray<T>): T[] {
    const rank = (record: UnsavedRecord) => (record.depth === null ? -1 : record.depth) + (record.inline ? 0.5 : 0);
    return [...records].sort((a, b) => rank(b) - rank(a));
}

/** The listed record `record` was opened on, if listed: the column level below it, or for a form below
 *  a field the record it sits in. None for the page, the column's first level and a form below a field
 *  of the page. */
export function parentOf<T extends UnsavedRecord>(record: T, records: ReadonlyArray<T>): T | undefined {
    if (record.depth === null) return undefined;
    const hostDepth = record.inline ? record.depth : record.depth - 1;
    if (hostDepth < 0) return undefined;
    return records.find((other) => other.depth === hostDepth && !other.inline);
}

/** Whether `record` can be kept with the ticks in `ticked`: every listed record below it is kept too. */
export function keepable(record: UnsavedRecord, records: ReadonlyArray<UnsavedRecord>, ticked: ReadonlySet<string>): boolean {
    const parent = parentOf(record, records);
    return !parent || (ticked.has(parent.id) && keepable(parent, records, ticked));
}
