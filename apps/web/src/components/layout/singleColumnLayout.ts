import { createContext, useContext } from 'react';

/**
 * @file A narrow place that asks the layouts inside it for one column (a small form right below a
 * reference field): every grid, of a region and of a slot, runs its items one below the other
 * instead of side by side, so a street and its house number do not squeeze past the edge.
 */

export const SingleColumnLayout = createContext(false);

/** Whether the layouts around the caller run in one column. */
export function useSingleColumnLayout(): boolean {
    return useContext(SingleColumnLayout);
}
