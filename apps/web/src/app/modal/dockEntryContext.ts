import { createContext, useContext } from 'react';

/**
 * @file The record window of the page's record column a form sits in (`RecordWindow` docked): its id,
 * its label and its level in the column. The "Save changes?" question names a form by it and saves the
 * column's top level first. A centred window resets it (`Modal`): a form there is not in the column.
 */

export interface DockEntryInfo {
    id: string;
    /** The window's label, e.g. the reference field's label "Customer". */
    label: string;
    /** Level in the column, 0 = the first record opened from the page. */
    depth: number;
}

export const DockEntryContext = createContext<DockEntryInfo | null>(null);

/** The column window around the caller; `null` on the page itself or in a centred window. */
export function useDockEntry(): DockEntryInfo | null {
    return useContext(DockEntryContext);
}
