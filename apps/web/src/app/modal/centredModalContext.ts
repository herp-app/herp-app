import { createContext, useContext } from 'react';

/**
 * @file Marks content rendered inside a centred modal of the global stack (`Modal`). A record window
 * opened from there stays a centred window too (`RecordWindow`): the page's record column sits behind
 * the modal's backdrop and could not be used.
 */

export const CentredModalContext = createContext<boolean>(false);

/** Whether the caller renders inside a centred modal. */
export function useInCentredModal(): boolean {
    return useContext(CentredModalContext);
}
