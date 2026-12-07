import { createContext, useContext } from 'react';

/**
 * @file What a list (a multiple field) tells the items in it. A list that creates new records
 * itself (its own "New Address" button below the items) says so, and its items leave out their own
 * create button: creating belongs to the list, not to one of its rows. A form opened from an item
 * (below it or in a window) resets it for its own fields.
 */

export interface MultipleListInfo {
    /** The list has its own button to create a new record for it. */
    createsNewItems: boolean;
}

export const MultipleListContext = createContext<MultipleListInfo | null>(null);

/** The list around the caller; `null` outside a list. */
export function useMultipleList(): MultipleListInfo | null {
    return useContext(MultipleListContext);
}
