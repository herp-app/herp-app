import { createContext, useContext } from 'react';

/**
 * @file A small form open right below a reference field (create or edit the referenced record where
 * the person is working, instead of a record window): what record it holds. The "Save changes?"
 * question names the form by it ("New Address") and saves it just before the record the field
 * belongs to. A record window or centred window opened from inside it resets it.
 */

export interface InlineRecordInfo {
    /** The referenced record's kind, already translated, e.g. "Address". */
    label: string;
}

export const InlineRecordContext = createContext<InlineRecordInfo | null>(null);

/** The form-below-a-field around the caller; `null` elsewhere. */
export function useInlineRecord(): InlineRecordInfo | null {
    return useContext(InlineRecordContext);
}
